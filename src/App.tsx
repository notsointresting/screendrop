import { useState, useEffect, useRef, useMemo } from 'react';
import {
  Monitor, MicOff, Save, LogOut, FileText,
  Loader, Search, RefreshCw, Clock,
  Upload, CloudOff, Pause, Play,
  ShieldCheck, Lock, Cloud, MousePointerClick, Video, ChevronRight, Check
} from 'lucide-react';
import { useGoogleAuth } from './context/GoogleAuthContext';
import { useAudioRecorder } from './hooks/useAudioRecorder';
import { useGoogleDrive } from './hooks/useGoogleDrive';
import { useToast } from './components/Toast';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useRetryQueue } from './hooks/useRetryQueue';
import { ProgressBar } from './components/ProgressBar';
import { SESSION_TYPES, DEFAULT_SESSION_TYPE, type SessionType } from './constants/sessionTypes';
import './App.css';

export default function App() {
  const { accessToken, accessTokenRef, user, login, logout, isLoading: authLoading, tokenExpiry } = useGoogleAuth();
  const { isRecording, isPaused, recordingStream, chunks, currentChunkIndex, latestBlob, error: recError, startRecording, pauseRecording, resumeRecording, stopRecording, resetRecording } = useAudioRecorder();
  const { uploadChunk, saveFinalNote, fetchNotes, notes, isSaving, isListing, uploadingChunk, error: driveError } = useGoogleDrive(accessTokenRef);
  const toast = useToast();
  const { pendingCount, isRetrying, retryAll, queueUpload } = useRetryQueue(accessTokenRef);

  const [uploadProgress] = useState<number | null>(null);

  const [sessionTimeLeft, setSessionTimeLeft] = useState<number>(0);

  useEffect(() => {
    if (!tokenExpiry) {
      setSessionTimeLeft(0);
      return;
    }

    const updateTimer = () => {
      const remaining = Math.max(0, Math.floor((tokenExpiry - Date.now()) / 1000));
      setSessionTimeLeft(remaining);
      // Token auto-renews silently ~5 min before expiry (GoogleAuthContext), so no popup here.
      // Only warn if a silent renew somehow failed and we're genuinely about to lapse mid-recording.
      if (remaining === 30 && isRecording) {
        toast.warning('Auto-renew didn’t go through — click "Extend" to keep saving to Drive.');
      }
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [tokenExpiry, isRecording]); // eslint-disable-line

  const formatSessionTime = (seconds: number) => {
    if (seconds <= 0) return 'Expired';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  const [sessionType, setSessionType] = useState<SessionType>(DEFAULT_SESSION_TYPE);
  const [sessionName, setSessionName] = useState('');
  const [search, setSearch] = useState('');
  const [byoClientId, setByoClientId] = useState(() => localStorage.getItem('screendrop_client_id') ?? '');

  const handleSaveClientId = () => {
    const v = byoClientId.trim();
    if (!v) return;
    localStorage.setItem('screendrop_client_id', v);
    window.location.reload();
  };
  const handleClearClientId = () => {
    localStorage.removeItem('screendrop_client_id');
    window.location.reload();
  };

  const [recordingDuration, setRecordingDuration] = useState(0);
  const recordingStartRef = useRef<Date | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const activeSessionNameRef = useRef('');
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (videoRef.current && recordingStream) {
      videoRef.current.srcObject = recordingStream;
    }
  }, [recordingStream]);

  useEffect(() => { if (accessToken) fetchNotes(); }, [accessToken]); // eslint-disable-line

  useEffect(() => {
    if (isRecording && !isPaused) {
      if (!recordingStartRef.current) recordingStartRef.current = new Date();
      timerRef.current = setInterval(() =>
        setRecordingDuration((prev) => prev + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
      if (!isRecording) {
        setRecordingDuration(0);
        recordingStartRef.current = null;
      }
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isRecording, isPaused]);

  // Prevent accidental reloads/closes during active operations
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isRecording || isSaving) {
        e.preventDefault();
        e.returnValue = 'Recording or upload in progress. Are you sure you want to leave?';
        return e.returnValue;
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isRecording, isSaving]);

  // Show toast on errors
  useEffect(() => { if (recError) toast.error(recError); }, [recError]); // eslint-disable-line
  useEffect(() => { if (driveError) toast.error(driveError); }, [driveError]); // eslint-disable-line

  const formatDuration = (s: number) =>
    `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const autoProcessRef = useRef(false);

  // Auto-save to Drive when recording stops
  useEffect(() => {
    if (isRecording) {
      autoProcessRef.current = false;
      return;
    }
    if (!latestBlob || autoProcessRef.current) return;
    autoProcessRef.current = true;

    (async () => {
      toast.info('☁ Saving to Google Drive...');
      const name = activeSessionNameRef.current?.trim() || `${sessionType.label} ${new Date().toTimeString().slice(0, 5)}`;
      const id = await saveFinalNote(name, latestBlob);
      if (id) {
        toast.success('Saved to Google Drive!');
        fetchNotes();
      } else {
        // Save failed — queue for retry
        toast.warning('Auto-save failed. Saved locally — will retry on re-auth.');
        await queueUpload(name, latestBlob);
      }
    })();
  }, [isRecording, latestBlob]); // eslint-disable-line

  const handleStart = async () => {
    // Keep whatever the user just typed. Only clear the *previous* finished recording's
    // artifacts — do NOT wipe the name (that was the bug that erased the typed title).
    const typedName = sessionName.trim();
    if (latestBlob) resetRecording();

    activeSessionNameRef.current = typedName;

    const detectedLabel = await startRecording(
      (chunk) => uploadChunk(chunk, activeSessionNameRef.current)
    );

    // Auto-fill a title from the shared window ONLY when the user left the field blank.
    // On cancel, detectedLabel is '' so the typed name survives for the retry.
    if (detectedLabel && !typedName) {
      setSessionName(detectedLabel);
      activeSessionNameRef.current = detectedLabel;
    }
  };

  const handleSave = async () => {
    const name = sessionName.trim() || `${sessionType.label} ${new Date().toTimeString().slice(0, 5)}`;
    const id = await saveFinalNote(name, latestBlob);
    if (id) {
      toast.success('Saved to Google Drive! 🎉');
      setSessionName('');
      resetRecording(); fetchNotes();
    } else {
      toast.warning('Save failed — queued locally for retry.');
      await queueUpload(name, latestBlob || undefined);
    }
  };

  // Keyboard shortcuts
  useKeyboardShortcuts(useMemo(() => ({
    onToggleRecording: () => { isRecording ? stopRecording() : handleStart(); },
    onSave: () => { if (canSave) handleSave(); },
    onToggleSettings: () => {},
    onCloseModal: () => {},
    onRefreshNotes: () => fetchNotes(),
  }), [isRecording, isSaving])); // eslint-disable-line

  const filteredNotes = notes.filter((n) => n.name.toLowerCase().includes(search.toLowerCase()));
  const canSave = latestBlob && !isSaving && !isRecording;

  if (!accessToken) {
    const customActive = !!localStorage.getItem('screendrop_client_id');
    return (
      <div className="login-screen">
        <main className="login-card">

          {/* 1 · Brand mark with breathing REC lamp */}
          <div className="login-brand">
            <div className="brand-mark">
              <Monitor size={22} strokeWidth={2} />
              <span className="brand-lamp" aria-hidden="true" />
            </div>
            <div className="brand-text">
              <span className="brand-name">Screendrop</span>
              <span className="brand-tag">Screen capture · to your Drive</span>
            </div>
          </div>

          {/* 2 · Headline + promise */}
          <div className="login-hero">
            <h1 className="login-headline">
              Record your screen. Keep <span className="accent">every second.</span>
            </h1>
            <p className="login-subline">
              Screendrop captures your screen straight to <strong>your own Google Drive</strong> as a
              clean <strong>MP4</strong> — no server, no accounts, no copies. Your recordings belong to
              you, <strong>100%</strong>.
            </p>
          </div>

          {/* 3 · Sign in with Google */}
          <div className="login-signin">
            <button
              className="btn-google"
              onClick={login}
              disabled={authLoading}
              aria-label="Sign in with Google"
            >
              {authLoading ? (
                <Loader size={19} className="spin" />
              ) : (
                <svg className="g-icon" viewBox="0 0 18 18" aria-hidden="true">
                  <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
                  <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
                  <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
                  <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.47.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
                </svg>
              )}
              {authLoading ? 'Connecting…' : 'Sign in with Google'}
            </button>
            <p className="login-scope">
              <Lock size={14} />
              <span>
                Only the <code>drive.file</code> scope is granted — Screendrop can see just the files it
                creates, never the rest of your Drive.
              </span>
            </p>
          </div>

          {/* 4 · How it works */}
          <section className="login-how" aria-label="How it works">
            <span className="section-eyebrow">How it works</span>
            <ol className="how-steps">
              <li className="how-step">
                <span className="how-num">1</span>
                <span className="how-icon"><MousePointerClick size={17} /></span>
                <span className="how-text"><b>Sign in with Google</b> — one click, no new account.</span>
              </li>
              <li className="how-step">
                <span className="how-num">2</span>
                <span className="how-icon"><Video size={17} /></span>
                <span className="how-text">Pick a <b>screen, window or tab</b> and hit record — with system audio.</span>
              </li>
              <li className="how-step">
                <span className="how-num">3</span>
                <span className="how-icon"><Cloud size={17} /></span>
                <span className="how-text">It <b>auto-saves as MP4</b> straight to your Drive.</span>
              </li>
            </ol>
          </section>

          {/* 5 · Your data stays yours (emerald trust panel) */}
          <section className="safety-panel" aria-label="Your data stays yours">
            <div className="safety-head"><ShieldCheck size={19} /> Your data stays yours</div>
            <ul className="safety-list">
              <li><Check size={15} /> Recordings upload directly to <strong>your</strong> Google Drive.</li>
              <li><Check size={15} /> We store <strong>nothing</strong> on our servers — no accounts, no copies.</li>
              <li><Check size={15} /> <code>drive.file</code> scope means the app only touches files it creates.</li>
            </ul>
          </section>

          {/* 6 · Advanced — bring your own Google Cloud */}
          <details className="login-advanced">
            <summary className="advanced-summary">
              <Lock size={14} className="lock" />
              Use your own Google Cloud (100% ownership)
              <ChevronRight size={16} className="chev" />
            </summary>
            <div className="advanced-body">
              <p className="advanced-note">
                Paste your own <b>OAuth Client ID</b> and Screendrop runs entirely on <b>your</b> Google
                Cloud project — your credentials, your quota, your rules. Nothing routes through us.
              </p>
              <span className={`byo-status ${customActive ? 'active' : 'preset'}`}>
                <span className="dot" aria-hidden="true" />
                {customActive ? 'Custom key active' : 'Preconfigured sign-in'}
              </span>
              <label className="byo-label" htmlFor="byo-client-id">OAuth Client ID</label>
              <input
                id="byo-client-id"
                className="byo-input"
                value={byoClientId}
                onChange={(e) => setByoClientId(e.target.value)}
                placeholder="xxxx.apps.googleusercontent.com"
                spellCheck={false}
                autoComplete="off"
              />
              <div className="byo-actions">
                <button className="btn-byo-save" onClick={handleSaveClientId}>Save &amp; reload</button>
                {customActive && (
                  <button className="btn-byo-reset" onClick={handleClearClientId}>
                    Reset to preconfigured sign-in
                  </button>
                )}
              </div>
            </div>
          </details>

          {/* 7 · Footnote */}
          <p className="login-footnote">Runs in your browser · no install · Chrome</p>

        </main>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-left">
          <FileText size={20} />
          <span>Screendrop</span>
        </div>
        <div className="header-right">
          {pendingCount > 0 && (
            <button className="btn-ghost" onClick={retryAll} disabled={isRetrying} title={`${pendingCount} pending upload(s) — click to retry`}>
              <CloudOff size={15} style={{ color: 'var(--red)' }} />
              <span style={{ fontSize: 11, color: 'var(--red)', marginLeft: 4 }}>{pendingCount}</span>
            </button>
          )}
          {tokenExpiry && (
            <div className={`session-timer ${sessionTimeLeft < 300 ? 'warning' : ''}`} title="Google Drive API Session Expiry">
              <span>Session: {formatSessionTime(sessionTimeLeft)}</span>
              <button className="btn-refresh-session" onClick={login} title="Extend session for 1 hour">
                <RefreshCw size={12} className={authLoading ? 'spin' : ''} />
              </button>
            </div>
          )}
          {user?.picture && <img src={user.picture} alt={user.name} className="avatar" />}
          <span className="user-name">{user?.name}</span>
          <button className="btn-ghost" onClick={logout} title="Sign out"><LogOut size={16} /></button>
        </div>
      </header>

      <div className="app-body">
        <main className="panel panel-editor">
          <div className="note-card">

            {/* Session type selector — hidden while recording */}
            {!isRecording && (
              <div className="session-type-grid">
                {SESSION_TYPES.map((t) => (
                  <button
                    key={t.id}
                    className={`session-type-btn ${sessionType.id === t.id ? 'active' : ''}`}
                    style={sessionType.id === t.id ? { '--st-color': t.color } as React.CSSProperties : {}}
                    onClick={() => setSessionType(t)}
                    title={t.description}
                  >
                    <span className="st-icon">{t.icon}</span>
                    <span className="st-label">{t.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Session name input */}
            <input
              className="title-input"
              placeholder={`${sessionType.label} name (e.g. ${sessionType.description})…`}
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              disabled={isRecording}
            />

            {/* Action bar */}
            <div className="action-bar">
              {!isRecording ? (
                <button className="btn-record" onClick={handleStart}
                  title="Ctrl+Shift+R"
                  style={{ '--rec-color': sessionType.color } as React.CSSProperties}>
                  <Monitor size={17} /> Record {sessionType.label}
                </button>
              ) : (
                <>
                  <button className="btn-record recording" onClick={stopRecording} title="Ctrl+Shift+R">
                    <MicOff size={17} /> Stop
                  </button>
                  <button className={`btn-pause ${isPaused ? 'paused' : ''}`} onClick={isPaused ? resumeRecording : pauseRecording} title={isPaused ? 'Resume recording' : 'Pause recording'}>
                    {isPaused ? <Play size={15} /> : <Pause size={15} />}
                    {isPaused ? 'Resume' : 'Pause'}
                  </button>
                  <span className="recording-indicator">
                    <span className={`pulse-dot ${isPaused ? 'paused' : ''}`} />{formatDuration(recordingDuration)}{isPaused && <span className="paused-label">PAUSED</span>}
                  </span>
                </>
              )}

              {canSave && (
                <button className="btn-primary ml-auto" onClick={handleSave} disabled={isSaving} title="Ctrl+S">
                  {isSaving ? <Loader size={16} className="spin" /> : <Save size={16} />}
                  {isSaving ? 'Saving…' : 'Save to Drive'}
                </button>
              )}
            </div>

            {/* Upload progress bar */}
            {uploadProgress !== null && (
              <ProgressBar progress={uploadProgress} label={`Uploading… ${Math.round(uploadProgress)}%`} />
            )}

            {/* Chunk sweep status */}
            {(isRecording || chunks.length > 0) && (
              <div className="chunk-status">
                <span className="box-label">Auto-sweep</span>
                <div className="chunk-pills">
                  {chunks.map((c) => (
                    <span key={c.index} className={`chunk-pill ${uploadingChunk === c.index ? 'uploading' : 'done'}`}>
                      {uploadingChunk === c.index
                        ? <><Loader size={11} className="spin" /> Uploading chunk {c.index + 1}…</>
                        : <><Upload size={11} /> Chunk {c.index + 1} saved</>}
                    </span>
                  ))}
                  {isRecording && (
                    <span className="chunk-pill current">Chunk {currentChunkIndex + 1} recording… (auto-saves hourly)</span>
                  )}
                </div>
              </div>
            )}

            {/* Live video preview during recording */}
            {isRecording && recordingStream ? (
              <div className="video-preview-container">
                <span className="box-label">Live Recording Feed</span>
                <video ref={videoRef} autoPlay playsInline muted className="live-video-preview" />
              </div>
            ) : !isRecording && !latestBlob ? (
              <div className="note-editor" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 14 }}>
                Click "Record" to start capturing your screen. The recording will auto-save to Google Drive.
              </div>
            ) : !isRecording && latestBlob ? (
              <div className="note-editor" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: 14 }}>
                ✅ Recording complete! It has been auto-saved to Google Drive.
              </div>
            ) : null}
          </div>
        </main>

        {/* RIGHT: saved notes */}
        <aside className="panel panel-notes">
          <div className="notes-header">
            <span className="notes-title">Saved Recordings</span>
            <button className="btn-ghost" onClick={fetchNotes} title="Refresh (Ctrl+Shift+F)" disabled={isListing}>
              <RefreshCw size={15} className={isListing ? 'spin' : ''} />
            </button>
          </div>
          <div className="search-bar">
            <Search size={14} className="search-icon" />
            <input className="search-input" placeholder="Search recordings…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="notes-list">
            {isListing && notes.length === 0 && <div className="notes-empty"><Loader size={18} className="spin" /></div>}
            {!isListing && filteredNotes.length === 0 && (
              <div className="notes-empty">
                <span style={{ fontSize: 28 }}>📭</span>
                <span>{search ? 'No recordings match.' : 'No saved recordings yet.'}</span>
              </div>
            )}
            {filteredNotes.map((note) => (
              <div key={note.id} className="note-item">
                <div className="note-item-meta">
                  <span className="note-item-name">{note.name}</span>
                  <span className="note-item-date">
                    <Clock size={11} />
                    {new Date(note.createdTime).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <div className="note-item-actions">
                  {note.hasVideo && <span className="tag">🎬 MP4</span>}
                </div>
              </div>
            ))}
          </div>
          <div className="notes-hint">
            {pendingCount > 0
              ? <><CloudOff size={12} style={{ display: 'inline', marginRight: 4 }} />{pendingCount} pending upload(s) — will sync on re-auth</>
              : 'Recordings auto-save hourly during capture'}
          </div>
        </aside>
      </div>
    </div>
  );
}
