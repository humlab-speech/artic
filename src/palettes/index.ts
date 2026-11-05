import ipa from './ipa.json';
import extIpa from './ext-ipa.json';
import prosodic from './prosodic.json';
import type { Palette } from './types';

export type { Palette, PaletteGroup, PaletteKey } from './types';

export const palettes: Palette[] = [ipa, extIpa, prosodic] as Palette[];
