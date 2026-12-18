// Array position is the chapter ID stored in profiles and sent over the wire.
/** @type {{name: string, map: string, rival: string, coach: string,
 * type: import('../game/config.js').Archetype, difficulty: string, teamSize: number,
 * intro: string, dialogue: [string, string], stakes: string, choices: [id: string, label: string, makeItTakeIt: boolean][], after: string}[]} */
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
      'The lights flicker on at the Brooklyn cage. You have no crew, no reputation, and one chance to earn an invite to the underground league. Jay takes the ball and points to the exit.',
    dialogue: [
      'Maya: Let the scoreboard introduce you.',
      'Jay: New face? This court has already got a king.',
    ],
    stakes: 'Win your place in the league.',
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
      'A video of your Brooklyn win lands you in Barcelona. Rui has watched every clip and knows your favourite moves. A scout waits by the fence, but only one player gets the international invite.',
    dialogue: ['Dario: Change the rhythm before he reads you.', 'Rui: I know every move you have.'],
    stakes: 'Earn the international invitation.',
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
      'Tokyo, rooftop court. The league pairs you with Sol, a talented guard who has never trusted a teammate. Kenji and his partner are undefeated. There is no room for one-person highlights tonight.',
    dialogue: [
      'Nina: Make Sol part of the game.',
      'Kenji: Two strangers against a real team? Good luck.',
    ],
    stakes: 'Take down Tokyo’s unbeaten duo.',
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
      'Rain wipes the chalk from the semifinal court. Dante is the player who ended Maya’s own championship run. He wants to do the same to you; Sol watches from the bench.',
    dialogue: ['Isaac: Slow your feet, then explode.', 'Dante: Everyone slips eventually.'],
    stakes: 'Break through to the final.',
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
    intro:
      'The championship arena goes dark. A single spotlight finds the rim. Victor walks out to a crowd chanting his name. Sol passes you the ball, and the same coach who found you in Brooklyn takes a seat courtside.',
    dialogue: [
      'Amara: You already belong here. Finish what you started.',
      'Victor: The crown stays with me.',
    ],
    stakes: 'Win the championship with Sol.',
    choices: [
      ['learn', 'Play for the team.', false],
      ['challenge', 'Tell Victor you will leave a legacy.', true],
    ],
    after: 'The championship is yours. A new street legend is born.',
  },
];
