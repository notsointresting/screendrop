import { useState, useRef, useCallback } from 'react';

export interface RecordingChunk {
  blob: Blob;
  startTime: Date;
  index: number;
}

interface AudioRecorderState {
  isRecording: boolean;
  isPaused: boolean;
  chunks: RecordingChunk[];
  currentChunkIndex: number;
  latestBlob: Blob | null;
  error: string | null;
  recordingStream: MediaStream | null;
}

interface AudioRecorderActions {
  startRecording: (onChunkReady?: (chunk: RecordingChunk) => void, onFinalStop?: (blob: Blob) => void) => Promise<string>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopRecording: () => void;
  resetRecording: () => void;
}

const CHUNK_INTERVAL_MS = 60 * 60 * 1000; // 1 hour crash-safety sweep (token no longer expires under it — see GoogleAuthContext silent refresh)

// Prefer native MP4 (H.264/AAC): produces a clean, seekable file with correct duration —
// no transcode, no "repair needed". Chrome ships this when the OS has an H.264 encoder
// (true on Windows). Falls back to WebM where MP4 recording is unavailable.
// ponytail: WebM fallback lacks seek metadata; add a webm-duration-fix pass only if non-MP4 browsers show up.
function getBestMimeType(): string {
  const types = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return types.find((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';
}

function cleanTrackLabel(label: string): string {
  if (!label) return '';
  return label
    .replace(/\s*-\s*Google Chrome$/i, '')
    .replace(/\s*-\s*Chromium$/i, '')
    .replace(/\s*-\s*Microsoft Edge$/i, '')
    .replace(/\s*-\s*Brave$/i, '')
    .trim();
}

export function useAudioRecorder(): AudioRecorderState & AudioRecorderActions {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [recordingStream, setRecordingStream] = useState<MediaStream | null>(null);
  const [chunks, setChunks] = useState<RecordingChunk[]>([]);
  const [currentChunkIndex, setCurrentChunkIndex] = useState(0);
  const [latestBlob, setLatestBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const blobPartsRef = useRef<Blob[]>([]);
  const chunkStartTimeRef = useRef<Date>(new Date());
  const chunkIndexRef = useRef(0);
  const chunkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChunkReadyRef = useRef<((chunk: RecordingChunk) => void) | null>(null);
  const onFinalStopRef = useRef<((blob: Blob) => void) | null>(null);
  const isFinalStopRef = useRef(false);

  const startNewMediaRecorder = useCallback((stream: MediaStream) => {
    const mimeType = getBestMimeType();
    blobPartsRef.current = [];
    chunkStartTimeRef.current = new Date();

    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 400_000 });
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) blobPartsRef.current.push(e.data);
    };

    recorder.onstop = () => {
      const videoBlob = new Blob(blobPartsRef.current, { type: mimeType });

      const chunk: RecordingChunk = {
        blob: videoBlob,
        startTime: chunkStartTimeRef.current,
        index: chunkIndexRef.current,
      };
      setLatestBlob(videoBlob);
      setChunks((prev) => [...prev, chunk]);

      // Only upload chunk if it's a rolling mid-recording chunk, not the final stop
      if (!isFinalStopRef.current) {
        onChunkReadyRef.current?.(chunk);
      }

      if (isFinalStopRef.current) {
        isFinalStopRef.current = false;
        onFinalStopRef.current?.(videoBlob);
      }
    };

    recorder.start(5000);
  }, []);

  const rollChunk = useCallback((stream: MediaStream) => {
    mediaRecorderRef.current?.stop();
    chunkIndexRef.current += 1;
    setCurrentChunkIndex(chunkIndexRef.current);
    startNewMediaRecorder(stream);
    chunkTimerRef.current = setTimeout(() => rollChunk(stream), CHUNK_INTERVAL_MS);
  }, [startNewMediaRecorder]);

  const startRecording = useCallback(async (
    onChunkReady?: (chunk: RecordingChunk) => void,
    onFinalStop?: (blob: Blob) => void
  ) => {
    setError(null);
    setChunks([]);
    setIsPaused(false);
    chunkIndexRef.current = 0;
    setCurrentChunkIndex(0);
    onChunkReadyRef.current = onChunkReady ?? null;
    onFinalStopRef.current = onFinalStop ?? null;

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setError(
        msg.includes('NotAllowedError') || msg.includes('Permission')
          ? 'Screen share cancelled.'
          : `Could not start capture: ${msg || 'unknown error'}`
      );
      return '';
    }

    if (!stream.getAudioTracks().length) {
      setError('No audio captured. Enable "Share system audio" in the browser prompt.');
      stream.getTracks().forEach((t) => t.stop());
      return '';
    }

    streamRef.current = stream;
    setRecordingStream(stream);
    startNewMediaRecorder(stream);

    chunkTimerRef.current = setTimeout(() => rollChunk(stream), CHUNK_INTERVAL_MS);

    stream.getVideoTracks()[0].onended = () => stopRecording();

    setIsRecording(true);
    const rawLabel = stream.getVideoTracks()[0]?.label || '';
    return cleanTrackLabel(rawLabel);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNewMediaRecorder, rollChunk]);

  const pauseRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      recorder.pause();
      setIsPaused(true);
    }
  }, []);

  const resumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'paused') {
      recorder.resume();
      setIsPaused(false);
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (chunkTimerRef.current) clearTimeout(chunkTimerRef.current);
    isFinalStopRef.current = true;
    setIsPaused(false);
    // If paused, resume first so onstop fires correctly
    if (mediaRecorderRef.current?.state === 'paused') {
      mediaRecorderRef.current.resume();
    }
    mediaRecorderRef.current?.stop();
    mediaRecorderRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecordingStream(null);
    setIsRecording(false);
  }, []);

  const resetRecording = useCallback(() => {
    setChunks([]);
    setError(null);
    setCurrentChunkIndex(0);
    setLatestBlob(null);
    setIsPaused(false);
    setRecordingStream(null);
  }, []);

  return {
    isRecording,
    isPaused,
    recordingStream,
    chunks,
    currentChunkIndex,
    latestBlob,
    error,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    resetRecording,
  };
}
