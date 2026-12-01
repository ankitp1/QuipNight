import { push, ref, serverTimestamp, set } from 'firebase/database';
import { db } from './firebase';
import type { RoomData } from '../types/game';

export interface ErrorDiagnosticRecord {
  device: 'host' | 'phone';
  uid: string | null;
  action: string;
  targetPath?: string;
  errorCode: string;
  message: string;
  diagnosis: string;
  context: {
    phase?: string;
    round?: number;
    revealIndex?: number;
    revealStep?: string;
    finalStep?: string;
    playerRole?: string;
    playerConnected?: boolean;
  };
  clientTimeIso: string;
}

const LOCAL_ERROR_LOG_KEY = 'quipnight_error_logs_v1';
const MAX_LOCAL_LOGS = 50;

/**
 * Classifies an error message/code and inspects live room state to explain
 * *why* the error happened (especially PERMISSION_DENIED and timeouts).
 */
export function diagnoseError(params: {
  action: string;
  error: unknown;
  uid: string | null;
  room: RoomData | null;
  targetPath?: string;
}): { errorCode: string; message: string; diagnosis: string } {
  const message =
    params.error instanceof Error ? params.error.message : String(params.error ?? 'Unknown error');
  const lower = message.toLowerCase();

  let errorCode = 'UNKNOWN';
  if (lower.includes('permission_denied') || lower.includes('permission denied')) {
    errorCode = 'PERMISSION_DENIED';
  } else if (lower.includes('timeout') || lower.includes('timed out')) {
    errorCode = 'TIMEOUT';
  } else if (lower.includes('network') || lower.includes('offline') || lower.includes('disconnected')) {
    errorCode = 'NETWORK';
  } else if (lower.includes('auth')) {
    errorCode = 'AUTH';
  }

  const { room, uid, action } = params;
  const me = uid && room?.players ? room.players[uid] : undefined;

  if (errorCode === 'PERMISSION_DENIED') {
    if (!uid) {
      return {
        errorCode,
        message,
        diagnosis: 'Unauthenticated write: Firebase Anonymous Auth user was null.',
      };
    }
    if (!room) {
      return {
        errorCode,
        message,
        diagnosis: 'Room does not exist or has expired (>6h old).',
      };
    }
    if (me?.kicked) {
      return {
        errorCode,
        message,
        diagnosis: 'Player was kicked by the host (kicked === true blocks writes).',
      };
    }
    if (action === 'submitMatchupVote') {
      const round = room.state.round;
      const idx = room.state.revealIndex;
      const matchup = room.matchups?.[String(round)]?.[idx];
      if (room.state.phase !== 'REVEAL' || room.state.revealStep !== 'VOTING') {
        return {
          errorCode,
          message,
          diagnosis: `Voting window closed before vote arrived (room is in ${room.state.phase}/${room.state.revealStep}).`,
        };
      }
      if (matchup && (matchup.authorA === uid || matchup.authorB === uid)) {
        return {
          errorCode,
          message,
          diagnosis: 'Author attempted to vote on their own matchup (blocked by security rules).',
        };
      }
      if (room.votes?.[String(round)]?.[String(idx)]?.[uid]) {
        return {
          errorCode,
          message,
          diagnosis: 'Duplicate vote attempt: player already voted on this matchup (!data.exists()).',
        };
      }
    }
    if (action === 'submitAnswer') {
      if (me?.role !== 'player') {
        return {
          errorCode,
          message,
          diagnosis: `Non-player (role=${me?.role ?? 'none'}) attempted to submit an answer.`,
        };
      }
      if (
        room.state.phase !== 'ANSWERING' &&
        !(room.state.phase === 'FINAL_ROUND' && room.state.finalStep === 'ANSWERING')
      ) {
        return {
          errorCode,
          message,
          diagnosis: `Answering window closed before submission arrived (room is in ${room.state.phase}/${room.state.finalStep}).`,
        };
      }
    }
    if (action === 'submitFinalVotes') {
      if (room.state.phase !== 'FINAL_ROUND' || room.state.finalStep !== 'VOTING') {
        return {
          errorCode,
          message,
          diagnosis: `Final voting window closed (room is in ${room.state.phase}/${room.state.finalStep}).`,
        };
      }
      if (room.finalVotes?.[uid]) {
        return {
          errorCode,
          message,
          diagnosis: 'Duplicate final ballot attempt (!data.exists()).',
        };
      }
    }
    if (room.hostUid !== uid && action.startsWith('host:')) {
      return {
        errorCode,
        message,
        diagnosis: `Non-host uid (${uid}) attempted host-only action "${action}" (active hostUid is ${room.hostUid}).`,
      };
    }
    return {
      errorCode,
      message,
      diagnosis: `RTDB Security Rule rejected "${action}" in phase ${room.state.phase} (round ${room.state.round}). Check target path and rule predicates.`,
    };
  }

  if (errorCode === 'TIMEOUT') {
    return {
      errorCode,
      message,
      diagnosis: `Operation "${action}" timed out — check player/TV network connection or offer a grace check-in.`,
    };
  }

  if (errorCode === 'NETWORK') {
    return {
      errorCode,
      message,
      diagnosis: `Network interrupted during "${action}" (likely phone lock or Wi-Fi hiccup).`,
    };
  }

  return {
    errorCode,
    message,
    diagnosis: `Runtime error during "${action}": ${message}`,
  };
}

function saveLocalErrorLog(record: ErrorDiagnosticRecord): void {
  try {
    const raw = localStorage.getItem(LOCAL_ERROR_LOG_KEY);
    const existing: ErrorDiagnosticRecord[] = raw ? JSON.parse(raw) : [];
    const next = [...existing, record].slice(-MAX_LOCAL_LOGS);
    localStorage.setItem(LOCAL_ERROR_LOG_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function getLocalErrorLogs(): ErrorDiagnosticRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ERROR_LOG_KEY);
    return raw ? (JSON.parse(raw) as ErrorDiagnosticRecord[]) : [];
  } catch {
    return [];
  }
}

/**
 * Logs a structured, auto-diagnosed error to console, localStorage, and
 * Firebase RTDB `/rooms/{code}/errorLogs` (when a roomCode is active).
 */
export async function logGameError(params: {
  roomCode: string | null;
  device: 'host' | 'phone';
  uid: string | null;
  action: string;
  error: unknown;
  room: RoomData | null;
  targetPath?: string;
}): Promise<ErrorDiagnosticRecord> {
  const { errorCode, message, diagnosis } = diagnoseError({
    action: params.action,
    error: params.error,
    uid: params.uid,
    room: params.room,
    targetPath: params.targetPath,
  });

  const me = params.uid && params.room?.players ? params.room.players[params.uid] : undefined;

  const record: ErrorDiagnosticRecord = {
    device: params.device,
    uid: params.uid,
    action: params.action,
    ...(params.targetPath ? { targetPath: params.targetPath } : {}),
    errorCode,
    message: message.slice(0, 240),
    diagnosis: diagnosis.slice(0, 300),
    context: {
      ...(params.room?.state.phase ? { phase: params.room.state.phase } : {}),
      ...(typeof params.room?.state.round === 'number' ? { round: params.room.state.round } : {}),
      ...(typeof params.room?.state.revealIndex === 'number'
        ? { revealIndex: params.room.state.revealIndex }
        : {}),
      ...(params.room?.state.revealStep ? { revealStep: params.room.state.revealStep } : {}),
      ...(params.room?.state.finalStep ? { finalStep: params.room.state.finalStep } : {}),
      ...(me?.role ? { playerRole: me.role } : {}),
      ...(typeof me?.connected === 'boolean' ? { playerConnected: me.connected } : {}),
    },
    clientTimeIso: new Date().toISOString(),
  };

  console.error('[QuipNight ErrorLog]', JSON.stringify(record));
  saveLocalErrorLog(record);

  if (params.roomCode && params.uid) {
    try {
      const logRef = push(ref(db, `rooms/${params.roomCode}/errorLogs`));
      await set(logRef, {
        ...record,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Never recurse if logging itself fails (e.g., offline)
    }
  }

  return record;
}
