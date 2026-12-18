export const STORY_CAMPAIGN = {
  title: 'HOME COURT',
  tagline: 'Five courts. One neighborhood counting on you.',
  synopsis:
    'Maya has one place on the underground circuit. Earn it, find your crew, and bring the biggest night back to Brooklyn.',
  prologue:
    'The old Brooklyn court is empty by nine. The lights still work. Maya wants to give people a reason to turn them on again.',
};

/** @typedef {{speaker: string, role: string, text: string}} StoryLine */
/** @typedef {{title: string, response: StoryLine, epilogue: string}} StoryApproach */
/** @typedef {{name: string, map: string, rival: string, coach: string,
 * type: import('../game/config.js').Archetype, difficulty: string, teamSize: number,
 * intro: string, choices: [id: string, label: string, makeItTakeIt: boolean][], after: string,
 * act: string, place: string, time: string, stakes: string,
 * scout: {style: string, danger: string, plan: string}, dialogue: StoryLine[],
 * approaches: Record<string, StoryApproach>, loss: {line: string, tip: string},
 * courtside: {opening: string, leading: string, trailing: string, closing: string}}} StoryChapter */

// Array positions and choice IDs are saved in existing profiles. Keep them stable.
// Narrative fields describe the same matches; only the server grants progress and rewards.
/** @type {StoryChapter[]} */
export const CHAPTERS = [
  {
    name: 'A Light Left On',
    map: 'brooklyn',
    rival: 'Jay Flash Knox',
    coach: 'Maya Brooks',
    type: 'playmaker',
    difficulty: 'easy',
    teamSize: 1,
    act: 'THE INVITATION',
    place: 'Brooklyn, New York',
    time: '21:14 / THE LAST LIGHT',
    stakes: 'One place on the circuit. Jay thinks it already belongs to him.',
    intro:
      'Maya unlocks the gate for one more run. Jay has the invitation, the crowd, and no reason to share either. Tonight you give him one.',
    dialogue: [
      {
        speaker: 'Maya Brooks',
        role: 'YOUR COACH',
        text: 'I used to have to chase people off this court. Now I have to ask them to stay. Give them something worth watching.',
      },
      {
        speaker: 'Jay Flash Knox',
        role: 'THE LOCAL FAVORITE',
        text: 'Maya says you want my spot. That invitation has a name on it already.',
      },
      {
        speaker: 'You',
        role: 'THE NEW NAME',
        text: 'Then let me earn the right to cross it out.',
      },
    ],
    scout: {
      style: 'QUICK HANDS / QUICKER WORDS',
      danger: 'Jay changes direction to draw you away from the basket.',
      plan: 'Stay between him and the rim. Attack after he commits, then release your shot in the green.',
    },
    choices: [
      ['learn', 'I will earn the next possession.', false],
      ['challenge', 'Then make me give the ball back.', true],
    ],
    approaches: {
      learn: {
        title: 'EARN EVERY STOP',
        response: {
          speaker: 'Maya Brooks',
          role: 'YOUR COACH',
          text: 'Good. A basket buys you nothing on the next trip. Show me that you can get the ball back.',
        },
        epilogue:
          'Jay folds the invitation into your palm. “You kept coming back on defense. I respect that.” Maya stays behind to switch off the lights. For once, she is smiling.',
      },
      challenge: {
        title: 'MAKE THE RUN',
        response: {
          speaker: 'Jay Flash Knox',
          role: 'THE LOCAL FAVORITE',
          text: 'Keep it when you score? Fine. But that rule works for me too. Give me one opening and you might not touch it again.',
        },
        epilogue:
          'Jay hands over the invitation without a speech. Then he asks where your next game is. Someone at the fence starts chanting your name. Maya lets it carry.',
      },
    },
    after: 'The invitation is yours. The first stop is Barcelona. Now the whole block knows.',
    loss: {
      line: 'Jay keeps the invitation in his pocket. Maya leaves the gate open. “Nobody said it had to be the first night.”',
      tip: 'Stay in front of Jay before reaching for a steal. Create space before charging a shot.',
    },
    courtside: {
      opening: 'Let Jay make the first mistake. Stay between him and the rim.',
      leading: 'You have the lead. Protect the ball and take a clean look.',
      trailing: 'One stop gets you back in this. Do not chase his first move.',
      closing: 'This is the possession you came for. Finish the job.',
    },
  },
  {
    name: 'No Easy Way In',
    map: 'barcelona',
    rival: 'Rui Costa',
    coach: 'Dario Vega',
    type: 'defender',
    difficulty: 'normal',
    teamSize: 1,
    act: 'THE FIRST ROAD GAME',
    place: 'Barcelona, Spain',
    time: '18:42 / LAST LIGHT ON THE CONCRETE',
    stakes: 'The circuit is watching. Rui has already watched your tape.',
    intro:
      'Your Brooklyn clip made it here before you did. Rui knows your favorite move. Dario gives you one warning: highlights do not count as a plan.',
    dialogue: [
      {
        speaker: 'Dario Vega',
        role: 'COURTSIDE MENTOR',
        text: 'Rui watched that Brooklyn game three times. If you brought one move, he brought an answer.',
      },
      {
        speaker: 'Rui Costa',
        role: 'THE GATEKEEPER',
        text: 'Left shoulder. Crossover. Pull-up. I have seen your ending. Show me a different one.',
      },
      {
        speaker: 'You',
        role: 'THE VISITOR',
        text: 'You studied one night. I did not fly here to repeat it.',
      },
    ],
    scout: {
      style: 'DISCIPLINE / NO FREE SPACE',
      danger: 'Rui contests the shot when you drive straight into his position.',
      plan: 'Use a change of pace and a shot fake. A reset is better than a heavily contested attempt.',
    },
    choices: [
      ['learn', 'Let him think he has me figured out.', false],
      ['challenge', 'Make him defend another possession.', true],
    ],
    approaches: {
      learn: {
        title: 'READ THE FLOOR',
        response: {
          speaker: 'Dario Vega',
          role: 'COURTSIDE MENTOR',
          text: 'Every basket sends you back to defense. Learn something there. Bring it to your next attack.',
        },
        epilogue:
          'Rui asks to see your phone. He deletes the notes he made about your game and types two words: “Keep watching.” Dario sends the score to Maya before you can.',
      },
      challenge: {
        title: 'BREAK THE PATTERN',
        response: {
          speaker: 'Rui Costa',
          role: 'THE GATEKEEPER',
          text: 'You want to keep the ball after a make? Then you will have to find more than one way past me.',
        },
        epilogue:
          'Rui sits on the low wall, finally out of answers. “All right. You are more than that clip.” Dario slides a Tokyo address across the bench. There are two names on the next entry.',
      },
    },
    after: 'The next invitation is for two. In Tokyo, talent will not be enough on its own.',
    loss: {
      line: 'Rui taps his temple as he walks away. Dario does not look at the score. “Now you know what he knows. Change the question.”',
      tip: 'Change direction before your shot. Avoid charging while Rui is directly in front of you.',
    },
    courtside: {
      opening: 'He knows your first move. Save the second one for the space he leaves.',
      leading: 'Do not rush just because you found a gap. Make him work again.',
      trailing: 'Reset your feet. A clean shot matters more than a quick answer.',
      closing: 'Read his position before you commit. One good look.',
    },
  },
  {
    name: 'The Extra Pass',
    map: 'tokyo',
    rival: 'Kenji Ito',
    coach: 'Nina Sato',
    type: 'shooter',
    difficulty: 'normal',
    teamSize: 2,
    act: 'FIND YOUR CREW',
    place: 'Tokyo, Japan',
    time: '23:08 / ABOVE THE CITY',
    stakes: 'Two names on the entry. Only one ball on the court.',
    intro:
      'Nina introduces you to Sol on the way up to the rooftop. You have ten minutes to become a team. Kenji and his partner have played together for years.',
    dialogue: [
      {
        speaker: 'Nina Sato',
        role: 'THE CONNECTOR',
        text: 'This is Sol. You both earned this place. Neither of you earned the right to ignore the other.',
      },
      {
        speaker: 'Sol',
        role: 'YOUR TEAMMATE',
        text: 'I am not here to stand in the corner for somebody else’s highlight. If I cut, look up.',
      },
      {
        speaker: 'Kenji Ito',
        role: 'ROOFTOP REGULAR',
        text: 'You two still introducing yourselves? We can wait. Or we can keep score.',
      },
    ],
    scout: {
      style: 'DEEP RANGE / TWO-MAN PRESSURE',
      danger: 'Kenji can punish the space you leave while following the ball.',
      plan: 'Keep an eye on both opponents. B passes to Sol; N sends a bounce pass and M a lob.',
    },
    choices: [
      ['learn', 'Your read. Our next shot.', false],
      ['challenge', 'I attack. You keep us moving.', true],
    ],
    approaches: {
      learn: {
        title: 'TWO WAY TRUST',
        response: {
          speaker: 'Sol',
          role: 'YOUR TEAMMATE',
          text: 'Then we defend together too. Score, get back, find each other again. I can work with that.',
        },
        epilogue:
          'Sol holds out a fist before you even look at the scoreboard. Nina writes both your names on the semifinal list. For the first time, your invitation feels like it belongs to a crew.',
      },
      challenge: {
        title: 'KEEP THE FLOOR MOVING',
        response: {
          speaker: 'Sol',
          role: 'YOUR TEAMMATE',
          text: 'We keep it after a basket? Then keep looking for me. A run belongs to both of us.',
        },
        epilogue:
          'On the stairs, Sol is already talking about the next game. “Same deal. We keep moving.” You send Maya a photograph with two players in it. She replies with a picture of the Brooklyn fence, full again.',
      },
    },
    after: 'You have a crew now. The semifinal will test whether you can carry its trust alone.',
    loss: {
      line: 'Sol waits by the stairs. “I am coming back up. You coming?” Nina has already booked the next run.',
      tip: 'Pass when a defender closes your lane. Watch where Sol moves instead of forcing every shot yourself.',
    },
    courtside: {
      opening: 'Look for Sol. Make the defense cover the whole court.',
      leading: 'Keep moving the ball. Two players are harder to stop than one.',
      trailing: 'Find Sol before forcing another shot. Trust the space.',
      closing: 'Win this possession together. The best shot can belong to either of you.',
    },
  },
  {
    name: 'Under Pressure',
    map: 'rain',
    rival: 'Dante Price',
    coach: 'Isaac Cole',
    type: 'slasher',
    difficulty: 'hard',
    teamSize: 1,
    act: 'THE SEMIFINAL',
    place: 'The Rain Court',
    time: '00:36 / EVERY LIGHT REFLECTED',
    stakes: 'One game from the final. Dante wants the moment to get inside your head.',
    intro:
      'Sol is on the other side of the fence tonight. The semifinal is one-on-one. Dante has spent the warm-up talking about everything except basketball.',
    dialogue: [
      {
        speaker: 'Dante Price',
        role: 'THE PRESSURE TEST',
        text: 'Your teammate cannot take the last shot for you tonight. All those people back home are watching you now.',
      },
      {
        speaker: 'Isaac Cole',
        role: 'COURTSIDE MENTOR',
        text: 'He wants you to play the crowd, the score, the future. There is only one possession in front of you.',
      },
      {
        speaker: 'Sol',
        role: 'YOUR CREW',
        text: 'I will be right here when it is done. Take your time. Play your game.',
      },
    ],
    scout: {
      style: 'RIM PRESSURE / NO HESITATION',
      danger: 'Dante attacks the lane when you step too far away from the basket.',
      plan: 'Use C to stay in a defensive stance and G to contest. Sprint in short bursts so you have stamina for the finish.',
    },
    choices: [
      ['learn', 'Slow it down. One good look.', false],
      ['challenge', 'Let the next run settle this.', true],
    ],
    approaches: {
      learn: {
        title: 'HOLD YOUR COMPOSURE',
        response: {
          speaker: 'Isaac Cole',
          role: 'COURTSIDE MENTOR',
          text: 'Trade possessions, not rushed shots. When you score, the work starts again at the other end.',
        },
        epilogue:
          'Dante stops talking before the final whistle. Isaac hands you a towel. “You heard him. You just did not let him choose your next move.” Sol has already called Maya.',
      },
      challenge: {
        title: 'OWN THE MOMENT',
        response: {
          speaker: 'Dante Price',
          role: 'THE PRESSURE TEST',
          text: 'Scorer keeps it. Good. No excuses about waiting for your turn. Take it from me.',
        },
        epilogue:
          'Dante catches the ball after the last basket and rolls it back to you. “Do that in the final.” Sol meets you at the gate. There is nothing left to qualify for.',
      },
    },
    after: 'The final is next. Maya is opening the Brooklyn court for everyone to watch.',
    loss: {
      line: 'Dante has the score. He does not have the last word. Isaac points back to the baseline. “When you are ready.”',
      tip: 'Keep stamina for defense. Stay close to the rim before going for a block, then choose a clean shot on your next trip.',
    },
    courtside: {
      opening: 'Forget the final for a moment. Play the possession in front of you.',
      leading: 'Do not give him a fast route back. Protect the lane.',
      trailing: 'The score is information, not a deadline. One stop first.',
      closing: 'Breathe. The next good decision is enough.',
    },
  },
  {
    name: 'Home Court',
    map: 'arena',
    rival: 'Victor Stone',
    coach: 'Amara Reyes',
    type: 'balanced',
    difficulty: 'hard',
    teamSize: 2,
    act: 'THE FINAL',
    place: 'The Circuit Arena',
    time: '20:00 / THE WHOLE BLOCK IS WATCHING',
    stakes: 'Victor has the title. You and Sol have a reason to bring it home.',
    intro:
      'On your phone, Maya turns the camera toward the Brooklyn court. The fence is packed. Then Sol taps your shoulder. The arena lights are coming up.',
    dialogue: [
      {
        speaker: 'Maya Brooks',
        role: 'A CALL FROM HOME',
        text: 'Look at this place. I do not have to ask anyone to stay tonight. Whatever happens, you did that.',
      },
      {
        speaker: 'Amara Reyes',
        role: 'FINALS MENTOR',
        text: 'Victor has won this before. That means he knows how much it hurts to lose. Make him feel that possibility.',
      },
      {
        speaker: 'Victor Stone',
        role: 'THE REIGNING CHAMPION',
        text: 'I know every name on this trophy. Give me a reason to remember yours.',
      },
      {
        speaker: 'Sol',
        role: 'YOUR TEAMMATE',
        text: 'Same court. Same ball. We know what to do.',
      },
    ],
    scout: {
      style: 'COMPLETE GAME / CHAMPIONSHIP PATIENCE',
      danger: 'Victor has no single weakness. His partner makes chasing the ball costly.',
      plan: 'Protect the paint, move the ball to Sol, and take the shot the defense leaves. You do not have to force the winning play alone.',
    },
    choices: [
      ['learn', 'Nobody brings this home alone.', false],
      ['challenge', 'Let them feel the whole run.', true],
    ],
    approaches: {
      learn: {
        title: 'FINISH AS A CREW',
        response: {
          speaker: 'Sol',
          role: 'YOUR TEAMMATE',
          text: 'Every basket sends us back to work. One stop, one pass, one shot. All the way home.',
        },
        epilogue:
          'Victor shakes both your hands. Sol lifts the trophy with you. Back in Brooklyn, Maya places a second ball by the gate for the kids who have been waiting. Tomorrow there will be another run.',
      },
      challenge: {
        title: 'LEAVE YOUR NAME',
        response: {
          speaker: 'Victor Stone',
          role: 'THE REIGNING CHAMPION',
          text: 'Then keep it when you score. But remember: champions can put a run together too.',
        },
        epilogue:
          'The last basket is still echoing when your phone starts ringing. Sol answers it and holds it toward the arena. From the other end comes the sound of a whole neighborhood, louder than any trophy ceremony.',
      },
    },
    after:
      'You earned a place on the biggest stage. You gave people a reason to come back to the smallest one. Home court is wherever your crew is.',
    loss: {
      line: 'Victor keeps the title for now. Sol stays beside you. On the phone, Maya says the lights are still on. The story is not over.',
      tip: 'Use the whole team. A pass can create a better shot than another dribble against two defenders.',
    },
    courtside: {
      opening: 'You earned this place. Trust Sol and play the whole floor.',
      leading: 'They will make a run. Keep your spacing and make the next pass.',
      trailing: 'The game is still here. Get a stop, find Sol, and build the next possession.',
      closing: 'Bring this one home. Make the right play, whoever takes the shot.',
    },
  },
];
