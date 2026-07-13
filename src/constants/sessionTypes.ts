export interface SessionType {
  id: string;
  label: string;
  icon: string;
  description: string;
  color: string; // accent color
}

export const SESSION_TYPES: SessionType[] = [
  {
    id: 'meeting',
    label: 'Meeting',
    icon: '👥',
    description: 'Team / client meeting',
    color: '#e5533b',
  },
  {
    id: 'study',
    label: 'Study',
    icon: '📚',
    description: 'Lecture / study session',
    color: '#3fa66a',
  },
  {
    id: 'training',
    label: 'Training',
    icon: '🎓',
    description: 'Course / training video',
    color: '#e0952b',
  },
  {
    id: 'interview',
    label: 'Interview',
    icon: '🤝',
    description: 'Job or podcast interview',
    color: '#4a9db0',
  },
  {
    id: 'brainstorm',
    label: 'Brainstorm',
    icon: '💡',
    description: 'Ideas / voice journal',
    color: '#d9689a',
  },
  {
    id: 'lecture',
    label: 'Lecture',
    icon: '🎙',
    description: 'Class / presentation',
    color: '#c9a23f',
  },
];

export const DEFAULT_SESSION_TYPE = SESSION_TYPES[0];
