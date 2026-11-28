function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function getRoundStartLine(round: number): string {
  if (round === 1) {
    return pick([
      'Welcome to Quip Night! Round one starts right now! Grab your phones and write something hilarious!',
      'Lights up, phones out! Round one is live — hit us with your funniest quips!',
      'It is officially Quip Night! You have two prompts on your phone — make the room laugh!',
    ]);
  }
  return pick([
    'Round two! Everything is worth DOUBLE points now! Time to bring out the big laughs!',
    'Hold on to your seats — Round two means double points! Check your phones and go!',
    'Double points in Round two! Nobody is safe on the leaderboard — start typing!',
  ]);
}

export function getTenSecondWarningLine(): string {
  return pick([
    'Ten seconds left! Lock in those quips!',
    'Only ten seconds on the clock! Type fast!',
    'Ten seconds! Do not leave it blank!',
  ]);
}

export function getMatchupIntroLine(matchupNumber: number, promptText: string): string {
  const intros = [
    `Matchup ${matchupNumber}!`,
    `Up next, matchup ${matchupNumber}!`,
    `Let's go to matchup ${matchupNumber}!`,
  ];
  return `${pick(intros)} ${promptText}`;
}

export function getAnswerReadoutLine(slot: 'A' | 'B', answerText: string): string {
  if (slot === 'A') {
    return `${pick(['Option A:', 'First up:', 'Contender A says:'])} ${answerText}`;
  }
  return `${pick(['Going up against Option B:', 'And Option B says:', 'Versus:'])} ${answerText}`;
}

export function getVotingOpenLine(): string {
  return pick([
    'Vote on your phones right now!',
    'Time to vote! Pick your favorite on your phone!',
    'Phones up! Who takes the points?',
  ]);
}

export function getMatchupResultLine(params: {
  sweepWinner: 'A' | 'B' | null;
  winnerName: string | null;
  points: number;
  isTie: boolean;
}): string {
  if (params.sweepWinner && params.winnerName) {
    return pick([
      `Oh! Total sweep! ${params.winnerName} crushes it with every single vote, plus 250 bonus points!`,
      `Unanimous! ${params.winnerName} takes the sweep and an extra 250 bonus points!`,
    ]);
  }
  if (params.isTie) {
    return pick([
      'Whoa, dead even! It is a tie — split the points!',
      'A split crowd! Both players share the pot!',
    ]);
  }
  if (params.winnerName) {
    return pick([
      `${params.winnerName} takes the matchup with ${params.points} points!`,
      `Nice! ${params.winnerName} wins that one for ${params.points} points!`,
    ]);
  }
  return 'No votes cast on that one! Moving right along!';
}

export function getScoreboardLine(round: number, leaderName: string | undefined): string {
  if (!leaderName) return `That wraps up round ${round}!`;
  if (round === 1) {
    return `After round one, ${leaderName} is out in front!`;
  }
  return `Heading into the Final Round, ${leaderName} holds the lead!`;
}

export function getFinalRoundIntroLine(promptText: string): string {
  return `It is time for the Final Round! One prompt for everyone, 300 points per vote! Here it is: ${promptText}`;
}

export function getFinalVotingLine(): string {
  return 'All final quips are in! Spend your three votes on your phones right now!';
}

export function getChampionLine(winnerName: string | undefined, score: number): string {
  if (!winnerName) return 'What a game! Thanks for playing Quip Night!';
  return pick([
    `And your Champion of Quip Night is... ${winnerName}, with ${score} points! What a victory!`,
    `Give it up for ${winnerName}! Tonight's undisputed Champion of Quip Night with ${score} points!`,
  ]);
}
