export type PromptRating = 'family' | 'spicy' | 'unhinged';

export interface PromptTrigger {
  words: string[];
  comeback: string;
}

export interface PromptItem {
  id: string;
  text: string;
  rating: PromptRating;
  needsReference: boolean;
  triggers: PromptTrigger[];
}

export type GamePhase =
  | 'LOBBY'
  | 'ANSWERING'
  | 'REVEAL'
  | 'SCOREBOARD'
  | 'FINAL_ROUND'
  | 'GAME_OVER';

export type RevealStep = 'SHOW_ANSWERS' | 'VOTING' | 'RESULTS';
export type FinalStep = 'ANSWERING' | 'SHOW_ANSWERS' | 'VOTING' | 'RESULTS';

export type UiTheme = 'neon' | 'claude';

export interface RoomSettings {
  allowedRatings: Record<PromptRating, boolean>;
  answerTimeSec: number;
  voteTimeSec: number;
  finalAnswerTimeSec: number;
  finalVoteTimeSec: number;
  useSafetyQuips: boolean;
  theme?: UiTheme;
}

export interface RoomState {
  phase: GamePhase;
  round: number; // 0 = lobby, 1 = round 1, 2 = round 2, 3 = final round
  revealIndex: number;
  revealStep: RevealStep;
  finalStep: FinalStep;
  deadlineAt: number | null;
  paused: boolean;
  pausedRemainingMs: number | null;
  answerRevealCount: number; // 0, 1, 2 for staggered reveal on host
  awaitingCheckIn?: boolean;
  graceUsed?: boolean;
}

export interface PlayerRecord {
  id: string;
  name: string;
  avatarColor: string;
  role: 'player' | 'audience';
  connected: boolean;
  joinedAt: number;
  score: number;
  prevScore: number;
  kicked?: boolean;
}

export interface MatchupRecord {
  promptId: string;
  promptText: string;
  authorA: string;
  authorB: string;
  answerA: string | null;
  answerB: string | null;
  comebackA: string | null;
  comebackB: string | null;
  votesA: number;
  votesB: number;
  pointsA: number;
  pointsB: number;
  sweepWinner: 'A' | 'B' | null;
}

export interface AnswerSubmission {
  text: string;
  submittedAt: number;
}

export interface MatchupVote {
  choice: 'A' | 'B';
  votedAt: number;
}

export interface FinalRoundAnswer {
  text: string;
  comeback: string | null;
}

export interface FinalRoundResult {
  votes: number;
  points: number;
}

export interface FinalRoundData {
  promptId: string;
  promptText: string;
  authorOrder: string[];
  answers: Record<string, FinalRoundAnswer>;
  results?: Record<string, FinalRoundResult>;
}

export interface FinalVoteBallot {
  votes: Record<string, string>; // "0" | "1" | "2" -> targetUid
  votedAt: number;
}

export interface RoomData {
  hostUid: string;
  createdAt: number;
  settings: RoomSettings;
  state: RoomState;
  players?: Record<string, PlayerRecord>;
  usedPromptIds?: Record<string, boolean>;
  assignments?: Record<string, Record<string, Record<string, boolean>>>;
  matchups?: Record<string, MatchupRecord[]>;
  answers?: Record<string, Record<string, Record<string, AnswerSubmission>>>;
  votes?: Record<string, Record<string, Record<string, MatchupVote>>>;
  finalRound?: FinalRoundData;
  finalVotes?: Record<string, FinalVoteBallot>;
  extensionRequests?: Record<string, number>;
  errorLogs?: Record<
    string,
    {
      device: 'host' | 'phone';
      uid: string | null;
      action: string;
      errorCode: string;
      message: string;
      diagnosis: string;
      clientTimeIso: string;
      createdAt?: number;
    }
  >;
}

export const ROOM_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const MIN_PLAYERS = 3;
export const RECOMMENDED_MIN_PLAYERS = 4;
export const MAX_PLAYERS = 8;
