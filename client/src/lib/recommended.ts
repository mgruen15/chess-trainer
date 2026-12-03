import type { Color } from '../../../shared/types.ts';

/**
 * Hand-picked public Lichess studies. Only links and chapter ids live here; the content is
 * downloaded from Lichess at import time. `chapters` preselects the repertoire chapters and
 * leaves out model games, quiz copies and outdated chapters.
 */
export interface RecommendedStudy {
  url: string;
  title: string;
  author: string;
  color: Color;
  opening: string;
  level: string;
  note: string;
  chapters: string[];
}

export const RECOMMENDED: RecommendedStudy[] = [
  {
    url: 'https://lichess.org/study/9T9CZ1Hu',
    title: 'The Italian Game',
    author: 'CorradiniChess',
    color: 'white',
    opening: 'Italian Game',
    level: 'Beginner–intermediate',
    note: 'Short, almost fully annotated lessons: Giuoco Piano, Greco Attack, Pianissimo, Evans Gambit, Fegatello and Fried Liver. Quiz copies of each chapter are left out (the trainer quizzes you itself).',
    chapters: ['A3Iz0L0e', 'uXEJaOos', 'aaf7Kscc', 'mOymQoCK', 'SiWGsX0N', 'r3c36wcD', 'P7qwnkq1', 'TmY3L4qo', 'DkbhhL65'],
  },
  {
    url: 'https://lichess.org/study/KjivNw7F',
    title: 'Ideas in the London System',
    author: 'FunnyAnimatorJimTV',
    color: 'white',
    opening: 'London System',
    level: 'Beginner–intermediate',
    note: 'The main London ideas plus how to set up against ...d5, King\'s Indian, Grünfeld, the mirror, Benko, Benoni and Dutch. Model games and the Anti-London chapter are left out.',
    chapters: ['E9SccSB6', '2saKs20w', 'WOEDgrA0', 'BP0eJEKK', 'Z7RDkuTT', 'wCHfU2BA', 'wmu0bOgR', 'vkhdz80G', 'vWUFGUqC'],
  },
  {
    url: 'https://lichess.org/study/8isfzJc8',
    title: 'Learn the Caro-Kann like a BOSS',
    author: 'NoseKnowsAll',
    color: 'black',
    opening: 'Caro-Kann',
    level: 'Up to ~2000',
    note: 'Understanding over memorisation: Main line, Advance, Panov, Exchange, Fantasy and 2.Bc4, plus the typical traps. The long master games are left out.',
    chapters: ['1KZ4hbum', 'tepaSz5B', '1evJWF1f', 'eVs1lWOE', 'KUz9e09o', 'DPaoDDLo', 'b4EzCC5K', 'w5p78mFZ', 'zcDR5vrG', 'QAwVVX1S', '0dKnc31a'],
  },
  {
    url: 'https://lichess.org/study/8Uztu7Xx',
    title: 'Greatest Caro Kann: Living Repertoire',
    author: 'Kampfschach_Official',
    color: 'black',
    opening: 'Caro-Kann',
    level: 'Advanced (very deep)',
    note: 'A complete, deep repertoire against everything after 1...c6. Preselected: introduction, pawn structures and the 20 core chapters (thousands of moves, lines up to 40 moves deep). Better as a reference than as a first course.',
    chapters: ['ksvCm9r3', '7Tt1Sbk8', '78R1rBGy', 'aTjSTePl', '1VOCF309', 'YSwmWqyn', '1X0hkllD', 'KuJMTd7U', 'FbxRVEcs', '4ZBWbePD', 'CsvtG3sS', 'fj7uUZC7', 'Lvj2m3fi', 'hOKVR2Qg', 'JSbvRG5i', 'fHGTTzvI', 'v3QCarkp', 'YDjHAV8C', 'QtDgEoNh', 'weIx8OdH', '2g1NX01o', '9InbYtiB'],
  },
];
