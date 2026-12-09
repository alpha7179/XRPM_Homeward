function sprite(rows: string[], palette: Record<string, string>) {
  const canvas = document.createElement('canvas');
  canvas.width = rows[0].length;
  canvas.height = rows.length;
  const ctx = canvas.getContext('2d')!;
  rows.forEach((row, y) => [...row].forEach((pixel, x) => {
    if (palette[pixel]) {
      ctx.fillStyle = palette[pixel];
      ctx.fillRect(x, y, 1, 1);
    }
  }));
  return canvas;
}

const catRows = [
  '................', '..oo........oo..', '.ofpo......opfo.', '.offfoooooofffo.', '.offffddddffffo.',
  'offffffffffffffo', 'offweeffffeewffo', 'offeeeffffeeeffo', 'ofpffffppffffpfo', '.offffowwoffffo.',
  '..offwwwwwwffo..', '..ofwwwwwwwwfo..', '.offwwffffwwffo.', '.offfffddfffffo.', '.owwoffffffowwo.', '..oo.oooooo.oo..',
];
const catPalette = { o: '#3b2a2a', f: '#f4b46a', d: '#d98a3f', w: '#fff6e8', p: '#f59bb0', e: '#2a1f2f' };
const backOverrides: Record<number, string> = { 6: 'offffffffffffffo', 7: 'offffffffffffffo', 8: 'offffffffffffffo', 9: '.offffffffffffo.', 10: '..offffffffffo..', 11: '..offffddffffo..', 12: '.offffffffffffo.' };
const catBackRows = catRows.map((row, index) => backOverrides[index] ?? row);
const catBackWalkRows = catBackRows.slice(0, 14).concat(['..owwoffffowwo..', '...oo.oooo.oo...']);
const catWalkRows = catRows.slice(0, 14).concat(['..owwoffffowwo..', '...oo.oooo.oo...']);
const sideRows = ['...........o..o.', '..........ofoofo', '.o.......offfffo', 'ofo......offeffp', 'ofo.....offffwwo', '.of..oooffffwwo.',
  '..ofofffffffoo..', '...offdfdfffo...', '...offffffwfo...', '...offwwfffwwo..', '...ow.ow..ow.ow.', '...oo.oo..oo.oo.'];
const sideWalkRows = sideRows.slice(0, 10).concat(['....owow...owow.', '....oooo...oooo.']);
// 깜냥, the grey alley cat rival.
const strayPalette = { o: '#26232e', f: '#8e909e', d: '#5d5f6e', w: '#f4f1ea', p: '#f59bb0', e: '#2a1f2f' };
// 바둑이, the field dog (front, walk, bark and sleep frames), and the napping neighbour cat.
// v6 redesign: 20x18, drawn in the cat's sprite language (same outline colour, collar where the cat has its scarf) with dog traits —
// floppy brown ears, caramel eye patches, cream muzzle + big nose, tongue, white chest. Feet on the bottom row.
const dogRows = [
  '....................',
  '....oooooooooooo....',
  '..ooowwwwwwwwwwooo..',
  '.obbbwwwwwwwwwwbbbo.',
  '.oBbbPPPPwwPPPPbbBo.',
  '.oBbbPwePwwPewPbbBo.',
  '.obbbPeePwwPeePbbbo.',
  '.obbbPPPwnnwPPPbbbo.',
  '.obbbtwwccccwwtbbbo.',
  '.ooobwwwoppowwwbooo.',
  '...oowwwoccowwwoo...',
  '....orrrrrrrrrro....',
  '....oRRRRyyRRRRo....',
  '...owwwwwwwwwwwwo...',
  '..owwwwwccccwbbwwo..',
  '..owwwwwwwwwwbwwwo..',
  '..owwoowwwwwwoowwo..',
  '...oo.oooooooo.oo...',
];
const dogWalkRows = [
  '....................',
  '....oooooooooooo....',
  '..ooowwwwwwwwwwooo..',
  '.obbbwwwwwwwwwwbbbo.',
  '.oBbbPPPPwwPPPPbbBo.',
  '.oBbbPwePwwPewPbbBo.',
  '.obbbPeePwwPeePbbbo.',
  '.obbbPPPwnnwPPPbbbo.',
  '.obbbtwwccccwwtbbbo.',
  '.ooobwwwoppowwwbooo.',
  '...oowwwoccowwwoo...',
  '....orrrrrrrrrro....',
  '....oRRRRyyRRRRo....',
  '...owwwwwwwwwwwwo...',
  '..owwwwwccccwbbwwo..',
  '..owwwwwwwwwwbwwwo..',
  '..ooooowwwwwwoowwo..',
  '......oooooooo.oo...',
];
const dogBarkRows = [
  '....................',
  '....oooooooooooo....',
  '..ooowwwwwwwwwwooo..',
  '.obbbwwwwwwwwwwbbbo.',
  '.oBbbPPPPwwPPPPbbBo.',
  '.oBbbPwePwwPewPbbBo.',
  '.obbbPeePwwPeePbbbo.',
  '.obbbPPPwnnwPPPbbbo.',
  '.obbbtwwnnnnwwtbbbo.',
  '.ooobwwwnppnwwwbooo.',
  '...oowwwoppowwwoo...',
  '....orrrrrrrrrro....',
  '....oRRRRyyRRRRo....',
  '...owwwwwwwwwwwwo...',
  '..owwwwwccccwbbwwo..',
  '..owwwwwwwwwwbwwwo..',
  '..owwoowwwwwwoowwo..',
  '...oo.oooooooo.oo...',
];
const dogSleepRows = [
  '....................',
  '....oooooooooooo....',
  '..ooowwwwwwwwwwooo..',
  '.obbbwwwwwwwwwwbbbo.',
  '.oBbbPPPPwwPPPPbbBo.',
  '.oBbbPPPPwwPPPPbbBo.',
  '.obbbPooPwwPooPbbbo.',
  '.obbbPPPwnnwPPPbbbo.',
  '.obbbtwwccccwwtbbbo.',
  '.ooobwwwoppowwwbooo.',
  '...oowwwoccowwwoo...',
  '....orrrrrrrrrro....',
  '....oRRRRyyRRRRo....',
  '...owwwwwwwwwwwwo...',
  '..owwwwwccccwbbwwo..',
  '..owwwwwwwwwwbwwwo..',
  '..owwoowwwwwwoowwo..',
  '...oo.oooooooo.oo...',
];
const dogPalette = { o: '#352328', w: '#fff8ee', c: '#ecd9bd', b: '#8a5a3a', B: '#b07a4e', P: '#d29a62', e: '#24192b', n: '#1d1621', p: '#ff8fa8', t: '#ff9eb5', r: '#4a8fd6', R: '#2f6aa8', y: '#ffd35c' };
const neighborPalette = { o: '#3b2a2a', f: '#e8e0d0', d: '#b8a890', w: '#ffffff', p: '#f59bb0', e: '#2a1f2f' };
const fishRows = ['...oooo...', '.oobbbbo.o', 'oebbbbbbob', 'obbllllbob', '.ooblllo.o', '...oooo...'];
const fish = (body: string, light: string) => sprite(fishRows, { o: '#2b2140', e: '#ffffff', b: body, l: light });

export const SPRITES = {
  cat: sprite(catRows, catPalette),
  catWalk: sprite(catRows.slice(0, 14).concat(['..owwoffffowwo..', '...oo.oooo.oo...']), catPalette),
  catSleep: sprite(catRows.map((row, index) => index === 6 ? 'offffffffffffffo' : index === 7 ? 'offoooffffoooffo' : row), catPalette),
  catBack: sprite(catBackRows, catPalette),
  catBackWalk: sprite(catBackWalkRows, catPalette),
  catSide: sprite(sideRows, catPalette),
  catSideWalk: sprite(sideWalkRows, catPalette),
  stray: sprite(catRows, strayPalette),
  strayWalk: sprite(catWalkRows, strayPalette),
  strayBack: sprite(catBackRows, strayPalette),
  strayBackWalk: sprite(catBackWalkRows, strayPalette),
  straySide: sprite(sideRows, strayPalette),
  straySideWalk: sprite(sideWalkRows, strayPalette),
  dog: sprite(dogRows, dogPalette),
  dogB: sprite(dogWalkRows, dogPalette),
  dogBark: sprite(dogBarkRows, dogPalette),
  dogSleep: sprite(dogSleepRows, dogPalette),
  neighborSleep: sprite(catRows.map((row, index) => index === 6 ? 'offffffffffffffo' : index === 7 ? 'offoooffffoooffo' : row), neighborPalette),
  // 두둑 the sewer mole and 물결 the ferry otter.
  mole: sprite(['................', '.....oooooo.....', '....oyyyyyyo....', '...oyyywyyyyo...', '...obbbbbbbbo...', '...obbebbebbo...', '...obbbppbbbo...', '...obbbppbbbo...',
    '....obbbbbbo....', '...obbbbbbbbo...', '..obbbbwwbbbbo..', '..obbbwwwwbbbo..', '.ocbbbbwwbbbbco.', '.occbbbbbbbbcco.', '..oobbbbbbbboo..', '...obbo..obbo...'],
  { o: '#2f2a35', b: '#7a6a64', e: '#2a1f2f', p: '#f29bb0', w: '#a89a92', c: '#e8d8c0', y: '#f2c14e' }),
  otter: sprite(['................', '....oo....oo....', '...obbo..obbo...', '..obbbbooobbbo..', '..obbbbbbbbbbo..', '..obbebbbbebbo..', '..obbbbwwbbbbo..', '..obwwwnnwwwbo..',
    '...owwwwwwwwo...', '....obbbbbbo....', '...obbwwwwbbo...', '..obbbwwwwbbbo..', '..obbbwwwwbbbo..', '...obbbbbbbbo...', '...obbo..obbo...', '...oooo..oooo...'],
  { o: '#3a2a2a', b: '#9a6a3e', w: '#f1e3c8', e: '#2a1f2f', n: '#2a1f2f' }),
  fish1: fish('#b8c4d0', '#e6eef5'),
  fish3: fish('#3f7cc4', '#d8eef8'),
  fish5: fish('#ff7a8a', '#ffd6dc'),
  fish10: fish('#ffcf3d', '#fff3a0'),
  gugu: sprite([
    '................', '......oooo......', '.....oggggo.....', '....oggwegoyyo..', '....oggggggoo...', '....onvnvnno....',
    '...onvnvnvngo...', '..oggggggggggo..', '.oggGGGGggggggo.', '.ogGGGGGGgggggo.', 'oGGGGGGGgggggo..', 'ooGGGGGgggggo...',
    '...oggggggo.....', '....oooooo......', '.....y..y.......', '....yy..yy......',
  ], { o: '#2d2a3a', g: '#a7a9c4', G: '#7d7fa0', n: '#4fbf9f', v: '#8d6cc9', e: '#2a1f2f', y: '#f2a541', w: '#ffffff' }),
  mongsil: sprite([
    '................', '..ooo......ooo..', '.obbbo....obbbo.', '.obbbwoooowbbbo.', '.obbwwwwwwwwbbo.', '.obbwwwwwwwwbbo.',
    '..obweewweewbo..', '..owwwwnnwwwwo..', '..owwccnnccwwo..', '...owcwppwcwo...', '..owwwwwwwwwwo..', '.owwwwwwwwwwwwo.',
    '.owwcwwwwwwcwwo.', '.owwwwwwwwwwwwo.', '.owwo.owwo.owwo.', '..oo...oo...oo..',
  ], { o: '#3b2f2f', w: '#fffaf0', c: '#f1e3c8', b: '#a86a3d', e: '#2a1f2f', n: '#2a1f2f', p: '#f07a8a' }),
  chizu: sprite([
    '................', '..ooo....ooo....', '.oppro..orppo...', '.opprooooorppo..', '..orrrrrrrrrro..', '..orrerrrrerro..',
    '..orrrrnnrrrro..', '...orrwwwwrro...', '....orrrrrro....', '...oRRrrrrRRo...', '..oRRrrrrrrRRo..', '..oRrrwwwwrrRo..',
    '..oRrrwwwwrrRo..', '...oRRrrrrRRo.pp', '....oooooooo.p..', '....pp....pp.p..',
  ], { o: '#2f2a35', r: '#b9a7a0', R: '#8f7c78', p: '#f6a6b8', e: '#2a1f2f', w: '#fff8f0', n: '#f07a8a' }),
  kkwak: sprite([
    '................', '.....oooo.......', '....owwwwo......', '....owewwo......', '....owwwwoyyo...', '....owwwwyyyyo..',
    '....obbbbooo....', '...obbbbbo......', '..owwwwwwwoo....', '.owwwwwwwwwwo...', 'owwwcccwwwwwwo..', 'owwcccccwwwwwo..',
    '.owwcccwwwwwo...', '..owwwwwwwwo....', '...oooooooo.....', '.....yy.yy......',
  ], { o: '#3a3340', w: '#fffdf5', c: '#e8e2d0', y: '#f5a623', e: '#2a1f2f', b: '#5b8bd9' }),
  kkiruk: sprite([
    '................', '....oooo........', '...owwwwo.......', '...owwewo.......', '...owwwwoyyy....', '...owwwwwyyro...',
    '....owwwwooo....', '....owwwwwo.....', '..oggwwwwwwo....', '.oGggwwwwwwwo...', 'oGGgggwwwwwwwo..', 'oGGGgggwwwwwwo..',
    '.oGGGgggwwwwo...', '..ooGGoooooo....', '.....y...y......', '....yy..yy......',
  ], { o: '#2f3340', w: '#ffffff', g: '#9fb0c4', G: '#5e6f86', y: '#f7c548', r: '#e0524a', e: '#2a1f2f' }),
  suah: sprite([
    '.....oooooo.....', '....ohhhhhhor...', '...ohhhhhhhhorr.', '...ohhhhhhhho...', '...ohssssssho...', '...ohsessesho...',
    '...ohpsmmspho...', '...ohhsssshho...', '....ohwwwwho....', '...obbbwwbbbo...', '..osbbbbbbbbso..', '..osbbbbbbbbso..',
    '...oBbbbbbbBo...', '..oBBBBBBBBBBo..', '....oso..oso....', '....oo....oo....',
  ], { o: '#2f2633', h: '#5a3a2e', s: '#ffd9b8', e: '#2a1f2f', p: '#f59bb0', b: '#4a8fd6', B: '#2f6aa8', w: '#ffffff', r: '#e3524f', m: '#c0504d' }),
  cap: sprite(['..oooo..', '.oyyyyo.', 'oyrrrryo', 'oyrwrryo', 'oyrrrryo', '.oyyyyo.', '..oooo..', '........'], { o: '#3a2a30', r: '#e04848', y: '#ffd35c', w: '#fff' }),
  ball: sprite(['..oooo..', '.ottwto.', 'otttwtto', 'ottwttto', 'otwtttto', '.owttto.', '..oooo..', '........'], { o: '#2f3a20', t: '#c8e64a', w: '#fffbe8' }),
  cheese: sprite(['........', '......o.', '....ooYo', '..ooyyYo', '.oyyYyyo', 'oyyyyyYo', 'oYyyYyyo', 'oooooooo'], { o: '#6a4a1f', y: '#ffd35c', Y: '#e6a92e' }),
  duck: sprite(['..ooo...', '.oyyyob.', '.oyeyobb', '..oyyo..', '.oyyyyo.', 'oyyyyyyo', '.oyyyyo.', '..oooo..'], { o: '#7a5a1a', y: '#ffe066', e: '#2a1f2f', b: '#f5a623' }),
  shell: sprite(['...oo...', '..opPo..', '.opPpPo.', 'opPpPpPo', 'opPpPpPo', '.opPpPo.', '..oPPo..', '...oo...'], { o: '#7a3a55', p: '#ffd0e0', P: '#f08ab0' }),
};
