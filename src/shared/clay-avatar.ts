export const clayCharacters = [
  'drop',
  'ball',
  'ghost',
  'heart',
  'flower',
  'planet',
  'crystal',
  'pencil',
  'fox',
  'cat',
  'dog',
  'owl',
  'frog',
  'penguin',
  'duck',
] as const;

export const clayColors = [
  'pink',
  'tangerine',
  'butter',
  'leaf',
  'mint',
  'sky',
  'iris',
  'chalk',
  'ink',
] as const;

export type ClayCharacter = (typeof clayCharacters)[number] | 'nod';
export type ClayColor = (typeof clayColors)[number];

export interface ClayAvatarConfig {
  character: ClayCharacter;
  color: ClayColor;
}

export const defaultNodClayAvatar: ClayAvatarConfig = { character: 'nod', color: 'pink' };
export const defaultBotClayAvatar: ClayAvatarConfig = { character: 'ball', color: 'pink' };

const formerCharacters: Record<string, ClayCharacter> = {
  blob: 'ball',
  diamond: 'crystal',
  pill: 'drop',
  bolt: 'crystal',
  star: 'crystal',
  cube: 'ball',
  sphere: 'ball',
  clover: 'flower',
  hexagon: 'crystal',
  triangle: 'drop',
  robot: 'ball',
  pet: 'ball',
  rover: 'ball',
  computer: 'ball',
  'ufo-2': 'crystal',
  helmet: 'ball',
  bear: 'dog',
  'penguin-2': 'penguin',
  mushroom: 'flower',
  floppy: 'ball',
  elephant: 'dog',
  octopus: 'ghost',
  hedgehog: 'fox',
  phone: 'ball',
  tv: 'ball',
  monitor: 'ball',
  handheld: 'ball',
  top: 'drop',
  unicycle: 'ball',
  'floppy-bot': 'ball',
  cloud: 'ball',
  'crystal-kite': 'crystal',
  'crystal-scoop-wide': 'crystal',
  invader: 'ghost',
  'pixel-heart': 'heart',
  'pixel-skull': 'ghost',
  'pixel-cat': 'cat',
  'pixel-slime': 'drop',
  'pixel-rocket': 'pencil',
  'pixel-cactus': 'flower',
  'pixel-potion': 'drop',
  'pixel-star': 'crystal',
};

const characterSet = new Set<string>(clayCharacters);
const colorSet = new Set<string>(clayColors);
const formerAccessory = /^[hfb]=[a-z]+$/;

export function formatClayAvatar(config: ClayAvatarConfig): string {
  return `clay:${config.character}:${config.color}`;
}

export function parseClayAvatar(value: string): ClayAvatarConfig | null {
  if (!value.startsWith('clay:')) return null;
  const [, saved, color, ...rest] = value.split(':');
  if (!saved || !color || !colorSet.has(color) || rest.length > 3) return null;
  if (!rest.every((part) => formerAccessory.test(part))) return null;
  const character = characterSet.has(saved)
    ? (saved as ClayCharacter)
    : Object.hasOwn(formerCharacters, saved)
      ? formerCharacters[saved]!
      : null;
  if (!character) return null;
  return { character, color: color as ClayColor };
}

export function isClayAvatar(value: string): boolean {
  return parseClayAvatar(value) !== null;
}

export const defaultBotClayPresets: readonly string[] = [
  'owl:mint',
  'fox:tangerine',
  'duck:butter',
  'dog:sky',
  'cat:iris',
  'frog:leaf',
  'ghost:chalk',
  'penguin:sky',
  'flower:pink',
].map((preset) => `clay:${preset}`);

export function pickBotClayAvatar(usedAvatars: readonly string[]): string {
  const used = new Set(usedAvatars);
  const free = defaultBotClayPresets.filter((preset) => !used.has(preset));
  const choices = free.length ? free : defaultBotClayPresets;
  return choices[Math.floor(Math.random() * choices.length)]!;
}
