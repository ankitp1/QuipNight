import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { ref, set, update } from 'firebase/database';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'quip-night-rules-test';
const DB_URL = `http://127.0.0.1:9000/?ns=${PROJECT_ID}`;
const ROOM = 'ABCD';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  const rules = readFileSync(resolve(process.cwd(), 'database.rules.json'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: {
      host: '127.0.0.1',
      port: 9000,
      rules,
    },
  });
});

afterAll(async () => {
  if (testEnv) {
    await testEnv.cleanup();
  }
});

beforeEach(async () => {
  await testEnv.clearDatabase();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.database(DB_URL);
    await set(ref(db, `rooms/${ROOM}`), {
      hostUid: 'host-1',
      createdAt: Date.now(),
      settings: {
        allowedRatings: { family: true, spicy: true, unhinged: false },
        answerTimeSec: 90,
        voteTimeSec: 20,
        finalAnswerTimeSec: 90,
        finalVoteTimeSec: 30,
        useSafetyQuips: true,
      },
      state: {
        phase: 'ANSWERING',
        round: 1,
        revealIndex: 0,
        revealStep: 'SHOW_ANSWERS',
        finalStep: 'ANSWERING',
        deadlineAt: Date.now() + 60000,
        paused: false,
        pausedRemainingMs: null,
        answerRevealCount: 0,
      },
      players: {
        'player-1': {
          id: 'player-1',
          name: 'Alice',
          avatarColor: '#ff3d8b',
          role: 'player',
          connected: true,
          joinedAt: 1,
          score: 0,
          prevScore: 0,
        },
        'player-2': {
          id: 'player-2',
          name: 'Bob',
          avatarColor: '#00e0ff',
          role: 'player',
          connected: true,
          joinedAt: 2,
          score: 0,
          prevScore: 0,
        },
        'player-3': {
          id: 'player-3',
          name: 'Cara',
          avatarColor: '#ffc42e',
          role: 'player',
          connected: true,
          joinedAt: 3,
          score: 0,
          prevScore: 0,
        },
      },
      assignments: {
        '1': {
          'player-1': { p001: true, p003: true },
          'player-2': { p001: true, p002: true },
          'player-3': { p002: true, p003: true },
        },
      },
      matchups: {
        '1': [
          {
            promptId: 'p001',
            promptText: 'Prompt 1',
            authorA: 'player-1',
            authorB: 'player-2',
          },
        ],
      },
    });
  });
});

describe('Quip Night RTDB Security Rules', () => {
  it('blocks non-host from changing room state, allows host', async () => {
    const playerDb = testEnv.authenticatedContext('player-1').database(DB_URL);
    const hostDb = testEnv.authenticatedContext('host-1').database(DB_URL);

    await assertFails(update(ref(playerDb, `rooms/${ROOM}/state`), { phase: 'GAME_OVER' }));
    await assertSucceeds(update(ref(hostDb, `rooms/${ROOM}/state`), { phase: 'REVEAL' }));
  });

  it('allows a player to submit their own assigned answer, blocks editing others or unassigned prompts', async () => {
    const p1Db = testEnv.authenticatedContext('player-1').database(DB_URL);

    // Own assigned prompt -> allowed
    await assertSucceeds(
      set(ref(p1Db, `rooms/${ROOM}/answers/1/p001/player-1`), {
        text: 'My funny quip',
        submittedAt: Date.now(),
      })
    );

    // Another player's answer -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/answers/1/p001/player-2`), {
        text: 'Sabotage!',
        submittedAt: Date.now(),
      })
    );

    // Unassigned prompt (p002 is for player-2 & player-3) -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/answers/1/p002/player-1`), {
        text: 'Sneaking into another matchup',
        submittedAt: Date.now(),
      })
    );
  });

  it('enforces one vote per matchup and blocks authors from voting on their own matchup', async () => {
    // Move to REVEAL / VOTING as host
    const hostDb = testEnv.authenticatedContext('host-1').database(DB_URL);
    await assertSucceeds(
      update(ref(hostDb, `rooms/${ROOM}/state`), {
        phase: 'REVEAL',
        round: 1,
        revealIndex: 0,
        revealStep: 'VOTING',
      })
    );

    const p1Db = testEnv.authenticatedContext('player-1').database(DB_URL);
    const p2Db = testEnv.authenticatedContext('player-2').database(DB_URL);
    const p3Db = testEnv.authenticatedContext('player-3').database(DB_URL);

    // Authors (player-1 and player-2) cannot vote on matchup 0
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/votes/1/0/player-1`), { choice: 'A', votedAt: Date.now() })
    );
    await assertFails(
      set(ref(p2Db, `rooms/${ROOM}/votes/1/0/player-2`), { choice: 'B', votedAt: Date.now() })
    );

    // Eligible voter (player-3) can vote once
    await assertSucceeds(
      set(ref(p3Db, `rooms/${ROOM}/votes/1/0/player-3`), { choice: 'A', votedAt: Date.now() })
    );

    // Eligible voter cannot vote a second time / overwrite their vote
    await assertFails(
      set(ref(p3Db, `rooms/${ROOM}/votes/1/0/player-3`), { choice: 'B', votedAt: Date.now() })
    );
  });

  it('blocks self-voting and >3 votes in Final Round', async () => {
    const hostDb = testEnv.authenticatedContext('host-1').database(DB_URL);
    await assertSucceeds(
      update(ref(hostDb, `rooms/${ROOM}`), {
        finalRound: {
          promptId: 'p010',
          promptText: 'Final prompt',
          authorOrder: ['player-1', 'player-2', 'player-3'],
          answers: {
            'player-1': { text: 'Ans 1', comeback: null },
            'player-2': { text: 'Ans 2', comeback: null },
            'player-3': { text: 'Ans 3', comeback: null },
          },
        },
        state: {
          phase: 'FINAL_ROUND',
          round: 3,
          revealIndex: 0,
          revealStep: 'SHOW_ANSWERS',
          finalStep: 'VOTING',
          deadlineAt: Date.now() + 30000,
          paused: false,
          pausedRemainingMs: null,
          answerRevealCount: 0,
        },
      })
    );

    const p1Db = testEnv.authenticatedContext('player-1').database(DB_URL);

    // Self-vote -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/finalVotes/player-1`), {
        votes: { '0': 'player-1', '1': 'player-2' },
        votedAt: Date.now(),
      })
    );

    // 4th vote slot -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/finalVotes/player-1`), {
        votes: { '0': 'player-2', '1': 'player-2', '2': 'player-3', '3': 'player-3' },
        votedAt: Date.now(),
      })
    );

    // Valid 3-vote ballot -> allowed
    await assertSucceeds(
      set(ref(p1Db, `rooms/${ROOM}/finalVotes/player-1`), {
        votes: { '0': 'player-2', '1': 'player-2', '2': 'player-3' },
        votedAt: Date.now(),
      })
    );

    // Duplicate final ballot -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/finalVotes/player-1`), {
        votes: { '0': 'player-3' },
        votedAt: Date.now(),
      })
    );
  });

  it('allows a player to reconnect after phone lock (connected false -> true) while blocking score tampering', async () => {
    const p1Db = testEnv.authenticatedContext('player-1').database(DB_URL);

    // Simulate phone lock disconnect
    await assertSucceeds(set(ref(p1Db, `rooms/${ROOM}/players/player-1/connected`), false));

    // Simulate phone unlock reconnect
    await assertSucceeds(set(ref(p1Db, `rooms/${ROOM}/players/player-1/connected`), true));

    // Player still cannot tamper with their own score on reconnect
    await assertFails(update(ref(p1Db, `rooms/${ROOM}/players/player-1`), { score: 9999 }));
  });

  it('allows players to log structured error diagnostics and request a timeout grace extension', async () => {
    const p1Db = testEnv.authenticatedContext('player-1').database(DB_URL);

    // Append-only error diagnostic log -> allowed
    await assertSucceeds(
      set(ref(p1Db, `rooms/${ROOM}/errorLogs/log-1`), {
        device: 'phone',
        uid: 'player-1',
        action: 'submitMatchupVote',
        errorCode: 'PERMISSION_DENIED',
        message: 'Permission denied',
        diagnosis: 'Author attempted to vote on their own matchup',
        createdAt: Date.now(),
      })
    );

    // Overwriting an existing error log -> blocked
    await assertFails(
      set(ref(p1Db, `rooms/${ROOM}/errorLogs/log-1`), {
        device: 'phone',
        uid: 'player-1',
        action: 'tamper',
        errorCode: 'UNKNOWN',
        message: 'tamper',
        diagnosis: 'tamper',
        createdAt: Date.now(),
      })
    );

    // Player can request a "still here" timeout extension for themselves, not for others
    await assertSucceeds(set(ref(p1Db, `rooms/${ROOM}/extensionRequests/player-1`), Date.now()));
    await assertFails(set(ref(p1Db, `rooms/${ROOM}/extensionRequests/player-2`), Date.now()));
  });
});
