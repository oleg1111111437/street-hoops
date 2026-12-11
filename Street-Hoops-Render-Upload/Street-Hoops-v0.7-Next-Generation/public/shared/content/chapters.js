// Array position is the chapter ID stored in profiles and sent over the wire.
/** @type {{name: string, map: string, rival: string, coach: string,
 * type: import('../game/config.js').Archetype, difficulty: string, teamSize: number,
 * intro: string, choices: [id: string, label: string, makeItTakeIt: boolean][], after: string}[]} */
export const CHAPTERS = [
  {
    name: 'The Beginning',
    map: 'brooklyn',
    rival: 'Jay Flash Knox',
    coach: 'Maya Brooks',
    type: 'playmaker',
    difficulty: 'easy',
    teamSize: 1,
    intro:
      'A late-night run at Brooklyn is your first chance. Maya has seen your raw talent, but Jay owns this court.',
    choices: [
      ['learn', 'Listen to Maya and play patiently.', false],
      ['challenge', 'Tell Jay you are here to take the court.', true],
    ],
    after: 'The first crowd starts to remember your name.',
  },
  {
    name: 'Prove Yourself',
    map: 'barcelona',
    rival: 'Rui Costa',
    coach: 'Dario Vega',
    type: 'defender',
    difficulty: 'normal',
    teamSize: 1,
    intro:
      'A local tournament invitation arrives. Dario wants you to show that your defense is more than a highlight.',
    choices: [
      ['learn', 'Study Rui’s defensive habits.', false],
      ['challenge', 'Promise to attack the rim.', true],
    ],
    after: 'Your name is on the international streetball circuit.',
  },
  {
    name: 'The Streets',
    map: 'tokyo',
    rival: 'Kenji Ito',
    coach: 'Nina Sato',
    type: 'shooter',
    difficulty: 'normal',
    teamSize: 2,
    intro:
      'Nina introduces you to your new teammate, Sol. Tokyo is a two-player test of trust and spacing.',
    choices: [
      ['learn', 'Agree to share the ball with Sol.', false],
      ['challenge', 'Tell Sol to create space for your drives.', true],
    ],
    after: 'You and Sol have earned a place in the finals tour.',
  },
  {
    name: 'Rise to the Top',
    map: 'rain',
    rival: 'Dante Price',
    coach: 'Isaac Cole',
    type: 'slasher',
    difficulty: 'hard',
    teamSize: 1,
    intro:
      'A rain-soaked semifinal. Dante attacks every hesitation. Isaac tells you to keep your balance.',
    choices: [
      ['learn', 'Commit to taking good shots.', false],
      ['challenge', 'Accept Dante’s challenge.', true],
    ],
    after: 'Only the reigning street legend stands in your way.',
  },
  {
    name: 'Street Legend',
    map: 'arena',
    rival: 'Victor Stone',
    coach: 'Amara Reyes',
    type: 'balanced',
    difficulty: 'hard',
    teamSize: 2,
    intro: 'Victor and his teammate have never lost a final. Sol is ready. This is your moment.',
    choices: [
      ['learn', 'Play for the team.', false],
      ['challenge', 'Tell Victor you will leave a legacy.', true],
    ],
    after: 'The championship is yours. A new street legend is born.',
  },
];
