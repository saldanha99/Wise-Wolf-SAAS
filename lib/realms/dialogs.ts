// Conversas e missões. O inglês é o idioma do mundo: a criança escolhe o que
// dizer entre frases naturais. Não há "resposta errada" com punição: quando a
// frase não serve, o personagem reage como gente (e repete o modelo certo).
import { ITEMS, itemPhrase, LANTERN_COLORS, MAP, MISSIONS, NPCS, SPOTS, WISPLINGS, type ItemId, type MissionId, type NpcId, type Point, type WisplingId } from './data';
import { gateLines, pilotOf } from './missions/pilot';
import { completeMission, count, discoverNext, flag, flowerAt, give, has, isDone, nextMission, ready, setFlag, startMission, take, type GameState } from './state';

export interface Line { who: string; text: string; pt?: string }
export interface Choice { text: string; run: (s: GameState) => Talk }
export type TalkEvent =
  | { kind: 'mission-start'; mission: MissionId }
  | { kind: 'mission-done'; mission: MissionId }
  | { kind: 'item'; item: ItemId; n: number }
  | { kind: 'wispling'; id: WisplingId }
  | { kind: 'recast' }
  /** Abre a etapa atual da missão em dados (M01). */
  | { kind: 'activity' };
export interface Talk { state: GameState; lines: Line[]; choices?: Choice[]; events?: TalkEvent[] }

const npcName = (id: NpcId) => NPCS.find(n => n.id === id)!.name;
const say = (who: NpcId | 'WISE' | 'you', text: string): Line => ({ who: who === 'WISE' || who === 'you' ? who : npcName(who), text });
const end = (state: GameState, lines: Line[], events: TalkEvent[] = []): Talk => ({ state, lines, events });

function lanternOrder(): ('lantern1' | 'lantern2' | 'lantern3' | 'lantern4')[] { return ['lantern1', 'lantern2', 'lantern3', 'lantern4']; }

// --- Elder Rowan (o lobo ancião) ------------------------------------------------

function rowan(s: GameState): Talk {
  const nick = s.nickname;
  const next = nextMission(s);

  if (!isDone(s, 'm1') && s.active !== 'm1') {
    const askName = (st: GameState): Talk => ({
      state: st,
      lines: [say('rowan', 'Hello! My name is Rowan. What is your name?')],
      choices: [
        { text: `My name is ${nick}.`, run: introduce },
        { text: `I am ${nick}.`, run: introduce },
        { text: 'Goodbye!', run: x => ({ ...askName(x), lines: [say('rowan', 'Let’s start with hello.'), ...askName(x).lines.slice(0)] }) },
      ],
    });
    const introduce = (st: GameState): Talk => ({
      state: st,
      lines: [say('rowan', `Nice to meet you, ${nick}! Are you a new explorer?`)],
      choices: [
        { text: 'Yes, I am!', run: x => welcome(x, true) },
        { text: 'No, I’m not.', run: x => welcome(x, false) },
      ],
    });
    const welcome = (st: GameState, yes: boolean): Talk => end(startMission(st, 'm1'), [
      say('rowan', yes ? 'Wonderful! Every explorer needs friends.' : 'You can be an explorer today.'),
      say('rowan', 'Say hello to Hana, Momo and Kai. Then come back.'),
    ], [{ kind: 'mission-start', mission: 'm1' }]);
    return askName(s);
  }

  if (s.active === 'm1') {
    const n = ['hana', 'momo', 'kai'].filter(k => flag(s, `greet_${k}`)).length;
    if (n < 3) return end(s, [say('rowan', 'Keep going! Talk to the people on your list.')]);
    const done = give(completeMission(s, 'm1', 5), 'map');
    return end(done, [say('rowan', `Great job, ${nick}! Here is your map.`)], [{ kind: 'item', item: 'map', n: 1 }, { kind: 'mission-done', mission: 'm1' }]);
  }

  if (next === 'm2' && s.active !== 'm2') {
    return {
      state: s,
      lines: [say('rowan', 'Look, the valley is glowing! There are three little lights in the village.'), say('rowan', 'One is behind the big tree. One is under the bridge. One is next to the well. Can you find them?')],
      choices: [{ text: 'Yes, I can!', run: x => end(startMission(x, 'm2'), [say('rowan', 'Listen for “behind,” “under” and “next to.”')], [{ kind: 'mission-start', mission: 'm2' }]) }, { text: 'Not now, thank you.', run: x => end(x, [say('rowan', 'Come back when you are ready.')]) }],
    };
  }
  if (s.active === 'm2') {
    const n = ['bigTree', 'underBridge', 'nextToWell'].filter(k => flag(s, `light_${k}`)).length;
    if (n < 3) return end(s, [say('rowan', `${['One', 'Two', 'Three'][2 - n]} light${3 - n === 1 ? ' is' : 's are'} left.`)]);
    return end(completeMission(s, 'm2', 8), [say('rowan', 'You found all three lights!')], [{ kind: 'mission-done', mission: 'm2' }]);
  }

  if (next === 'm6' && s.active !== 'm6') {
    return {
      state: s,
      lines: [say('rowan', 'Oh dear… I can’t find my glasses! I can’t read anything.'), say('rowan', 'Grandma Ume is reading under the cherry tree. Ask her about my glasses.')],
      choices: [{ text: 'Sure! I’ll ask her.', run: x => end(startMission(x, 'm6'), [say('rowan', 'Ask Ume: “What are you doing?”')], [{ kind: 'mission-start', mission: 'm6' }]) }],
    };
  }
  if (s.active === 'm6') {
    if (!has(s, 'glasses')) return end(s, [say('rowan', 'Who saw my glasses?')]);
    return end(completeMission(take(s, 'glasses'), 'm6', 12), [say('rowan', 'My glasses! Now I can see you, ' + nick + '. Thank you!')], [{ kind: 'mission-done', mission: 'm6' }]);
  }

  if (next === 'm7' && s.active !== 'm7') {
    return {
      state: s,
      lines: [say('rowan', 'Something happened yesterday. Someone took the festival bell!'), say('rowan', 'Talk to Hana, Kenji and Mrs. Fern. Ask what they saw.')],
      choices: [{ text: 'Let’s find the bell!', run: x => end(startMission(x, 'm7'), [], [{ kind: 'mission-start', mission: 'm7' }]) }],
    };
  }
  if (s.active === 'm7') {
    if (!has(s, 'bell')) return end(s, [say('rowan', 'Ask them: “What did you see?”')]);
    return storyStep(s, 0, 0);
  }

  if (next === 'coop' && s.active !== 'coop') {
    return {
      state: s,
      lines: [
        say('rowan', 'There is a crystal on the island. The bridge is closed.'),
        say('rowan', 'You have the key. WISE knows the way. Lumi can open the bridge.'),
        say('rowan', 'Ask WISE about the crystal. Ask Lumi for help at the bridge.'),
      ],
      choices: [{ text: 'Let’s go!', run: x => end(give(startMission(x, 'coop'), 'bridge key'), [say('WISE', 'Tap a chat bubble to speak.')], [{ kind: 'mission-start', mission: 'coop' }, { kind: 'item', item: 'bridge key', n: 1 }]) }],
    };
  }
  if (s.active === 'coop') return end(s, [say('rowan', 'Ask WISE: “Where is the crystal?” Then ask Lumi: “Can you help me?”')]);

  if (next && next !== 'm2' && next !== 'm6' && next !== 'm7' && next !== 'coop') return end(s, [say('rowan', 'Talk to the villagers. Someone needs your help!')]);
  return end(s, [say('rowan', `Thank you, ${nick}! New places will open soon.`)]);
}

// História do sino (Past Simple): três frases em ordem; presente vira "recast".
const STORY: { past: string; present: string; recast: string }[] = [
  { past: 'Yesterday a little fox took the bell.', present: 'A little fox takes the bell.', recast: 'Listen again. Yesterday, a little fox took the bell. Try again.' },
  { past: 'It ran across the bridge and hid behind the old rock.', present: 'It runs across the bridge and hides behind the old rock.', recast: 'Listen again. It ran across the bridge and hid behind the rock. Try again.' },
  { past: 'Pebble pushed the rock, and we found the bell!', present: 'Pebble pushes the rock, and we find the bell!', recast: 'Listen again. Pebble pushed the rock, and we found the bell. Try again.' },
];

function storyStep(s: GameState, i: number, recasts: number): Talk {
  if (i === 0 && !flag(s, 'story_started')) s = setFlag(s, 'story_started');
  if (i >= STORY.length) {
    const done = completeMission(take(s, 'bell'), 'm7', 15);
    return end(done, [say('rowan', 'What a story! The bell is home again. The festival can begin!')], [{ kind: 'mission-done', mission: 'm7' }, ...(recasts ? [{ kind: 'recast' } as TalkEvent] : [])]);
  }
  const st = STORY[i];
  const options = i % 2 === 0 ? [st.past, st.present] : [st.present, st.past];
  return {
    state: s,
    lines: [say('rowan', i === 0 ? 'You found it! Tell me the story. What happened yesterday?' : i === 1 ? 'And then? What did the fox do?' : 'And how did you find it?')],
    choices: options.map(text => ({
      text,
      // Auditoria 02/12: presente não avança. Modelo corrigido e nova tentativa na MESMA etapa.
      run: x => (text === st.past ? { ...storyStep(x, i + 1, recasts), lines: [say('rowan', 'Yes!'), ...storyStep(x, i + 1, recasts).lines] } : { ...storyStep(x, i, recasts + 1), lines: [say('rowan', st.recast), ...storyStep(x, i, recasts + 1).lines] }),
    })),
  };
}

// --- outros moradores ---------------------------------------------------------------

function greet(s: GameState, id: 'hana' | 'momo' | 'kai', about: string): Talk | null {
  if (s.active !== 'm1' || flag(s, `greet_${id}`)) return null;
  return {
    state: s,
    lines: [say(id, 'Hello! What is your name?')],
    choices: [
      { text: `Hello! I’m ${s.nickname}. Nice to meet you!`, run: x => end(setFlag(x, `greet_${id}`), [say(id, `Nice to meet you too! I’m ${npcName(id)}. ${about}`)]) },
      { text: 'Bye!', run: x => end(x, [say(id, 'See you soon!')]) },
    ],
  };
}

function momo(s: GameState): Talk {
  const g = greet(s, 'momo', 'I make bread every morning.');
  if (g) return g;
  if (isDone(s, 'm2') && !isDone(s, 'm3') && s.active !== 'm3') {
    return {
      state: s,
      lines: [say('momo', `Hello, ${s.nickname}! I’m making a snack for the festival.`), say('momo', 'Can you bring me two apples and three eggs, please?')],
      choices: [
        { text: 'Sure! Two apples and three eggs.', run: x => end(startMission(x, 'm3'), [say('momo', 'Find apples by the big tree. Find eggs at the farm.')], [{ kind: 'mission-start', mission: 'm3' }]) },
        { text: 'Sorry, I can’t now.', run: x => end(x, [say('momo', 'That’s okay. Come back later!')]) },
      ],
    };
  }
  if (s.active === 'm3') {
    const a = count(s, 'apple'), e = count(s, 'egg');
    if (a >= 2 && e >= 3) {
      const done = give(completeMission(take(take(s, 'apple', 2), 'egg', 3), 'm3', 10), 'bread', 2);
      return end(done, [say('momo', 'Two apples and three eggs. Perfect! Here is some warm bread for you and your Wisplings.')], [{ kind: 'item', item: 'bread', n: 2 }, { kind: 'mission-done', mission: 'm3' }]);
    }
    return end(s, [say('momo', `I need two apples and three eggs. You have ${a} apple${a === 1 ? '' : 's'} and ${e} egg${e === 1 ? '' : 's'}.`)]);
  }
  return end(s, [say('momo', 'Mmm, can you smell the bread? It’s delicious!')]);
}

function hana(s: GameState): Talk {
  const g = greet(s, 'hana', 'I love flowers.');
  if (g) return g;
  if (s.active === 'm7' && !flag(s, 'w_hana')) return end(setFlag(s, 'w_hana'), [say('hana', 'Yesterday I saw a little fox near the bell. It was orange and very fast!')]);
  if (isDone(s, 'm3') && !isDone(s, 'm4') && s.active !== 'm4') {
    return {
      state: s,
      lines: [say('hana', 'The festival is tonight! Light the lanterns in order.'), say('hana', 'Light the red lantern. Then blue, then yellow, then green.')],
      choices: [{ text: 'Okay! Red, blue, yellow, green.', run: x => end(startMission(x, 'm4'), [say('hana', 'Yay! Thank you!')], [{ kind: 'mission-start', mission: 'm4' }]) }],
    };
  }
  if (s.active === 'm4') {
    const lit = lanternOrder().filter(k => flag(s, `lit_${k}`)).length;
    if (lit < 4) return end(s, [say('hana', `Lanterns on: ${['zero', 'one', 'two', 'three'][lit]} of four. Next: ${LANTERN_COLORS[lanternOrder()[lit]].name}.`)]);
    const found = discoverNext(completeMission(s, 'm4', 10));
    return end(found.state, [say('hana', found.found ? 'The lanterns are on! You found a Wispling!' : 'The lanterns are on!')], [...(found.found ? [{ kind: 'wispling', id: found.found } as TalkEvent] : []), { kind: 'mission-done', mission: 'm4' }]);
  }
  return end(s, [say('hana', 'The cherry blossoms are pink and white.')]);
}

function kai(s: GameState): Talk {
  const g = greet(s, 'kai', 'I have a big sister.');
  if (g) return g;
  if (isDone(s, 'm4') && !isDone(s, 'm5') && s.active !== 'm5') {
    return {
      state: s,
      lines: [say('kai', 'Can you help me? I can’t find my sister! Her name is Aya.'), say('kai', 'She has a blue hat and a yellow bag.')],
      choices: [{ text: 'Don’t worry. I can help you!', run: x => end(startMission(x, 'm5'), [say('kai', 'Look for a blue hat and a yellow bag.')], [{ kind: 'mission-start', mission: 'm5' }]) }],
    };
  }
  if (s.active === 'm5') {
    if (!flag(s, 'found_aya')) return end(s, [say('kai', 'My sister has a blue hat and a yellow bag. Where is she?')]);
    return end(completeMission(s, 'm5', 10), [say('kai', 'You found her! Thank you! You are my hero!')], [{ kind: 'mission-done', mission: 'm5' }]);
  }
  return end(s, [say('kai', 'My sister and I play here every day.')]);
}

function girl(s: GameState, id: 'aya' | 'mei' | 'yuki'): Talk {
  if (s.active !== 'm5') return end(s, [say(id, id === 'aya' ? 'I love walking by the river.' : 'Hello! What a nice day!')]);
  const replies: Record<typeof id, Talk> = {
    aya: { state: s, lines: [say('aya', 'Yes, I am! Is my brother looking for me?')], choices: [{ text: 'Yes! Kai is looking for you.', run: x => end(setFlag(x, 'found_aya'), [say('aya', 'Oh! Thank you. I’m going home now!')]) }] },
    mei: end(s, [say('mei', 'No, I’m not. I’m Mei. My bag is yellow, but my hat is red!')]),
    yuki: end(s, [say('yuki', 'No, I’m not. I’m Yuki. My hat is blue, but my bag is green.')]),
  };
  return { state: s, lines: [say(id, 'Hi! Can I help you?')], choices: [{ text: 'Are you Aya?', run: () => replies[id] }, { text: 'Sorry, bye!', run: x => end(x, [say(id, 'Bye!')]) }] };
}

function doing(s: GameState, id: 'ume' | 'mina' | 'kenji' | 'taro'): Talk {
  const npc = NPCS.find(n => n.id === id)!;
  if (id === 'taro') return end(s, [say('taro', 'Zzz… zzz…'), say('WISE', 'Shh! Taro is sleeping on the bench.')]);
  if (id === 'kenji' && s.active === 'm7' && !flag(s, 'w_kenji')) return end(setFlag(s, 'w_kenji'), [say('kenji', 'Yesterday I heard a bell. Ding, ding! The sound came from the old rock, across the bridge.')]);
  if (s.active !== 'm6') return end(s, [say(id, `I’m ${npc.doing}. It’s fun!`)]);
  const chain: Record<'ume' | 'mina' | 'kenji', { reply: string; flag: string; needs?: string }> = {
    ume: { reply: 'I’m reading. Ask Mina about the glasses.', flag: 'heard_ume' },
    mina: { reply: 'I’m painting. Kenji is fishing by the bridge. Ask him.', flag: 'heard_mina' },
    kenji: { reply: 'I’m fishing. Taro is sleeping on the bench. The glasses are next to him.', flag: 'heard_kenji' },
  };
  const c = chain[id];
  return {
    state: s,
    lines: [say(id, 'Oh, hello!')],
    choices: [
      { text: 'Hello! What are you doing?', run: x => end(setFlag(x, c.flag), [say(id, c.reply)]) },
      // Auditoria 02/12: "What do you do?" não dá a pista. Modelo corrigido e nova tentativa.
      { text: 'What do you do?', run: x => ({ ...doing(x, id), lines: [say(id, `I ${id === 'ume' ? 'read' : id === 'mina' ? 'paint' : 'fish'} every day. Right now, I’m ${npc.doing}.`), say('WISE', 'Ask: “What are you doing?”')], events: [{ kind: 'recast' }] }) },
    ],
  };
}

function fern(s: GameState): Talk {
  if (s.active === 'm7' && !flag(s, 'w_fern')) return end(setFlag(s, 'w_fern'), [say('fern', 'Yesterday the fox ran across the bridge. It hid behind the old rock, I think!')]);
  const buy = (item: ItemId, n: number, price: number) => (x: GameState): Talk => {
    if (x.petals < price) return end(x, [say('fern', `This costs ${price} coins. You have ${x.petals}.`)]);
    return end(give({ ...x, petals: x.petals - price }, item, n), [say('fern', `Here you are: ${itemPhrase(item, n)}.`)], [{ kind: 'item', item, n }]);
  };
  return {
    state: s,
    lines: [say('fern', 'Welcome to Fern’s Shop! What would you like?')],
    choices: [
      { text: 'Can I have three berries, please? (3 coins)', run: buy('berry', 3, 3) },
      { text: 'Can I have a blue flower, please? (2 coins)', run: buy('blue flower', 1, 2) },
      { text: 'Can I have two eggs, please? (2 coins)', run: buy('egg', 2, 2) },
      { text: 'Just looking, thank you!', run: x => end(x, [say('fern', 'Take your time!')]) },
    ],
  };
}

export function talkTo(s: GameState, id: NpcId): Talk {
  switch (id) {
    case 'rowan': return rowan(s);
    case 'momo': return momo(s);
    case 'hana': return hana(s);
    case 'kai': return kai(s);
    case 'aya': case 'mei': case 'yuki': return girl(s, id);
    case 'ume': case 'mina': case 'kenji': case 'taro': return doing(s, id);
    case 'fern': return fern(s);
  }
}

// --- objetos do mundo ---------------------------------------------------------------------

const near = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= 1;

/** Interação com o tile (x, y). Null se não há nada ali. */
export function interact(s: GameState, x: number, y: number, now: number): Talk | null {
  const t = MAP[y]?.[x];
  const here = { x, y };
  const spot = (Object.keys(SPOTS) as (keyof typeof SPOTS)[]).find(k => SPOTS[k].x === x && SPOTS[k].y === y);
  if (spot === 'gate') return end(pilotOf(s).done ? setFlag(s, 'gate_seen') : s, gateLines(s));

  // Luzes escondidas (m2): checa antes do objeto do tile.
  if (s.active === 'm2' && spot && ['bigTree', 'underBridge', 'nextToWell'].includes(spot) && !flag(s, `light_${spot}`)) {
    const where = spot === 'bigTree' ? 'behind the big tree' : spot === 'underBridge' ? 'under the bridge' : 'next to the well';
    let next = setFlag(s, `light_${spot}`);
    const n = ['bigTree', 'underBridge', 'nextToWell'].filter(k => flag(next, `light_${k}`)).length;
    if (n === 3) {
      const found = discoverNext(next);
      next = found.state;
      return end(next, [say('WISE', `You found a light ${where}! That’s three!`), say('WISE', found.found ? `The lights are dancing… it’s a Wispling! Meet ${WISPLINGS[found.found].name}, ${WISPLINGS[found.found].kind}.` : 'The lights are dancing!'), say('WISE', 'Let’s go back to Elder Rowan.')], found.found ? [{ kind: 'wispling', id: found.found }] : []);
    }
    return end(next, [say('WISE', `There is a little light ${where}! ${3 - n} more to find.`)]);
  }

  if (spot && spot.startsWith('lantern')) {
    const k = spot as 'lantern1' | 'lantern2' | 'lantern3' | 'lantern4';
    const info = LANTERN_COLORS[k];
    if (s.active !== 'm4') return end(s, [say('WISE', flag(s, `lit_${k}`) ? `The ${info.name} lantern is shining.` : `This is a ${info.name} lantern.`)]);
    if (flag(s, `lit_${k}`)) return end(s, [say('WISE', `The ${info.name} lantern is already on.`)]);
    const expected = lanternOrder().find(l => !flag(s, `lit_${l}`))!;
    if (expected !== k) return end(s, [say('WISE', `This is the ${info.name} lantern. Next, light the ${LANTERN_COLORS[expected].name} lantern ${LANTERN_COLORS[expected].where}.`)]);
    return end(setFlag(s, `lit_${k}`), [say('WISE', `You lit the ${info.name} lantern! ✨`)]);
  }

  if (spot === 'bench' || (x === SPOTS.bench.x && y === SPOTS.bench.y)) {
    if (s.active === 'm6' && flag(s, 'heard_kenji') && !has(s, 'glasses')) return end(give(s, 'glasses'), [say('WISE', 'Look! The glasses are next to Taro. You found them!')], [{ kind: 'item', item: 'glasses', n: 1 }]);
    return end(s, [say('WISE', 'A wooden bench. Taro likes to sleep here.')]);
  }

  if (spot === 'oldRock') {
    if (s.active !== 'm7') return end(s, [say('WISE', 'A very big, very old rock.')]);
    if (!(flag(s, 'w_hana') && flag(s, 'w_kenji') && flag(s, 'w_fern'))) return end(s, [say('WISE', 'Hmm, a big rock. Talk to Hana, Kenji and Mrs. Fern first!')]);
    if (has(s, 'bell')) return end(s, [say('WISE', 'The rock is out of the way. Take the bell to Rowan.')]);
    if (!s.wisplings.pebble.found) return end(s, [say('WISE', 'Find Pebble. Pebble can push the rock.')]);
    return {
      state: s,
      lines: [say('WISE', 'The rock is too heavy for us. Who can push heavy rocks?')],
      choices: [
        { text: 'Pebble, can you push the rock?', run: x => end(give({ ...x, companion: 'pebble' }, 'bell'), [say('WISE', 'Pebble pushed the rock! Look — the bell… and a sleepy little fox!'), say('WISE', 'Let’s take the bell to Elder Rowan.')], [{ kind: 'item', item: 'bell', n: 1 }]) },
        { text: 'Lumi, can you push the rock?', run: x => end(x, [say('WISE', 'Lumi can glow, but she can’t push rocks. Who is strong?')]) },
      ],
    };
  }

  if (spot === 'crystalBridge' || t === 'X') {
    if (flag(s, 'bridgeAwake')) return end(s, [say('WISE', 'The Crystal Bridge is awake. Let’s cross!')]);
    if (s.active !== 'coop') return end(s, [say('WISE', 'A crystal bridge. It is closed.')]);
    if (!s.wisplings.lumi.found) return end(s, [say('WISE', 'We need a friend who can glow.')]);
    return {
      state: s,
      lines: [say('WISE', 'The bridge is closed. Who can help?')],
      choices: [
        { text: 'Lumi, can you help me?', run: x => end(setFlag({ ...x, companion: 'lumi' }, 'bridgeAwake'), [say('WISE', 'Lumi is glowing. The bridge is open!'), say('WISE', 'Follow me! The crystal is on the island.')]) },
        { text: 'Pebble, can you help me?', run: x => end(x, [say('WISE', 'Pebble is strong, but this bridge needs light!')]) },
      ],
    };
  }

  if (spot === 'shrine') {
    if (s.active !== 'coop') return end(s, [say('WISE', isDone(s, 'coop') ? 'The crystal is shining for Sakura Valley.' : 'An old shrine with a sleeping crystal.')]);
    if (!flag(s, 'askedCrystal')) return end(s, [say('WISE', 'Is the crystal here? Ask me first: “Where is the crystal?”')]);
    return {
      state: s,
      lines: [say('WISE', 'Here is the crystal! It needs the key.')],
      choices: [{ text: 'I have the key!', run: x => end(completeMission(take(x, 'bridge key'), 'coop', 20), [say('WISE', 'The crystal is shining! Great job, team!'), say('rowan', 'The valley is bright again. Thank you, explorer!')], [{ kind: 'mission-done', mission: 'coop' }]) }],
    };
  }

  if (spot === 'workbench') return end(s, [say('WISE', 'Open your bag. Choose something to make.')]);

  const key = `${x},${y}`;
  if (t === 'A') {
    if (!ready(s, key, now)) return end(s, [say('WISE', 'No apples now. They will grow again soon.')]);
    return end(give({ ...s, picked: { ...s.picked, [key]: now } }, 'apple'), [say('WISE', 'You picked an apple! 🍎')], [{ kind: 'item', item: 'apple', n: 1 }]);
  }
  if (t === 'b') {
    if (!ready(s, key, now)) return end(s, [say('WISE', 'No berries now. Wait a little.')]);
    return end(give({ ...s, picked: { ...s.picked, [key]: now } }, 'berry', 2), [say('WISE', 'You picked two berries! 🫐')], [{ kind: 'item', item: 'berry', n: 2 }]);
  }
  if (t === 'c') {
    if (!ready(s, 'coop', now - 25_000)) return end(s, [say('WISE', 'No eggs yet. Come back soon.')]);
    return end(give({ ...s, picked: { ...s.picked, coop: now } }, 'egg'), [say('WISE', 'Cluck cluck! You found an egg. 🥚')], [{ kind: 'item', item: 'egg', n: 1 }]);
  }
  if (t === ',') {
    if (!ready(s, key, now)) return null;
    const f = flowerAt(x, y);
    return end(give({ ...s, picked: { ...s.picked, [key]: now } }, f), [say('WISE', `You picked a ${f}! ${ITEMS[f].emoji}`)], [{ kind: 'item', item: f, n: 1 }]);
  }
  if (t === 'W') return end(s, [say('WISE', 'An old well. The water is very cold!')]);
  if (t === 'D') return end(s, [say('WISE', 'The door is closed. Let’s explore outside!')]);
  void here; void near;
  return null;
}

/** O WISE responde ao chat rápido (versão solo do time). */
export function quickChat(s: GameState, phrase: string): Talk {
  const nick = s.nickname;
  switch (phrase) {
    case 'Where is the crystal?':
      if (s.active === 'coop') return end(setFlag(s, 'askedCrystal'), [say('WISE', 'The crystal is on the island. First, open the bridge.')]);
      return end(s, [say('WISE', 'The crystal? It’s sleeping on the island. Elder Rowan knows more!')]);
    case 'Hello!': return end(s, [say('WISE', `Hello, ${nick}! I’m always here with you.`)]);
    case 'Follow me!': return end(s, [say('WISE', 'I’m right behind you! Let’s go!')]);
    case 'Where are you?': return end(s, [say('WISE', 'I’m here, next to you!')]);
    case 'Can you help me?': {
      const m = s.active;
      return end(s, [say('WISE', m ? 'Of course! Look at the mission at the top of the screen.' : `Talk to ${NPCS.find(n => n.id === (MISSIONS.find(d => d.id === nextMission(s))?.giver ?? 'rowan'))!.name}.`)]);
    }
    case 'I found it!': return end(s, [say('WISE', 'Great job!')]);
    case 'Wait for me!': return end(s, [say('WISE', 'Okay, I’m waiting!')]);
    case 'Come here!': return end(s, [say('WISE', 'Coming!')]);
    case 'Let’s go!': return end(s, [say('WISE', 'Let’s go, explorer!')]);
    case 'Thank you!': return end(s, [say('WISE', 'You’re welcome!')]);
    case 'Great job!': return end(s, [say('WISE', 'You too!')]);
    case 'I have the key!': return end(s, [say('WISE', has(s, 'bridge key') ? 'Great! Now we need the crystal.' : 'Hmm, I can’t see a key in your bag.')]);
    case 'What are you doing?': return end(s, [say('WISE', 'I’m walking with you.')]);
    default: return end(s, [say('WISE', 'Let’s explore!')]);
  }
}

/** Texto do objetivo atual, em inglês simples. */
export function objective(s: GameState): string {
  const m = s.active;
  if (!m) {
    const next = nextMission(s);
    if (!next) return 'Explore Sakura Valley!';
    const giver = { m1: 'Elder Rowan', m2: 'Elder Rowan', m3: 'Momo', m4: 'Hana', m5: 'Kai', m6: 'Elder Rowan', m7: 'Elder Rowan', coop: 'Elder Rowan' }[next];
    return `Talk to ${giver}.`;
  }
  switch (m) {
    case 'm1': return `Say hello to Hana, Momo and Kai (${['hana', 'momo', 'kai'].filter(k => flag(s, `greet_${k}`)).length}/3).`;
    case 'm2': return 'Find the three lights. Ask WISE for a clue.';
    case 'm3': return `Bring Momo two apples (${Math.min(2, count(s, 'apple'))}/2) and three eggs (${Math.min(3, count(s, 'egg'))}/3).`;
    case 'm4': { const n = lanternOrder().filter(k => flag(s, `lit_${k}`)).length; return n < 4 ? `Light the ${LANTERN_COLORS[lanternOrder()[n]].name} lantern ${LANTERN_COLORS[lanternOrder()[n]].where}.` : 'Talk to Hana.'; }
    case 'm5': return flag(s, 'found_aya') ? 'Tell Kai you found Aya.' : 'Find Aya. She has a blue hat and a yellow bag.';
    case 'm6': return has(s, 'glasses') ? 'Take the glasses to Elder Rowan.' : 'Ask: “What are you doing?” Find Rowan’s glasses.';
    case 'm7': return has(s, 'bell') ? 'Tell Elder Rowan what happened.' : 'Ask Hana, Kenji and Mrs. Fern what they saw. Then find the bell.';
    case 'coop': return flag(s, 'bridgeAwake') ? 'Cross the bridge and find the crystal.' : !flag(s, 'askedCrystal') ? 'Ask WISE: “Where is the crystal?”' : 'Ask Lumi for help at the Crystal Bridge.';
  }
}

/** Onde ir agora (para a seta do objetivo). */
export function objectiveTarget(s: GameState): Point | null {
  const m = s.active;
  const npcPos = (id: NpcId) => NPCS.find(n => n.id === id)!.pos;
  if (!m) {
    const next = nextMission(s);
    if (!next) return null;
    return npcPos(({ m1: 'rowan', m2: 'rowan', m3: 'momo', m4: 'hana', m5: 'kai', m6: 'rowan', m7: 'rowan', coop: 'rowan' } as const)[next]);
  }
  if (m === 'm1') { const k = (['hana', 'momo', 'kai'] as const).find(x => !flag(s, `greet_${x}`)); return npcPos(k ?? 'rowan'); }
  if (m === 'm4') { const k = lanternOrder().find(l => !flag(s, `lit_${l}`)); return k ? SPOTS[k] : npcPos('hana'); }
  if (m === 'm5') return flag(s, 'found_aya') ? npcPos('kai') : null;
  if (m === 'coop') return flag(s, 'bridgeAwake') ? SPOTS.shrine : SPOTS.crystalBridge;
  if (m === 'm6' && has(s, 'glasses')) return npcPos('rowan');
  if (m === 'm7' && has(s, 'bell')) return npcPos('rowan');
  return null;
}
