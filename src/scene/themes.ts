import type { ThemeId } from '../types/spatial';

export interface SceneThemePalette {
  id: ThemeId;
  name: string;
  subtitle: string;
  backgroundHex: string;
  fogHex: string;
  plasterBase: string;
  plasterNoise: string;
  slatBase: string;
  slatGrain: string;
  slatOrientation: 'vertical' | 'horizontal';
  floorBase: string;
  floorVein: string;
  ceilingBase: string;
  bezelHex: string;
  shelfHex: string;
  monolithHex: string;
  brassHex: string;
  ringHex: string;
  coveLightHex: string;
  keyLightHex: string;
  keyLightIntensity: number;
  ambientHex: string;
  ambientIntensity: number;
  gazeLightHex: string;
  gazeLightIntensity: number;
  shadowPlaneColor: string;
  shadowPlaneOpacity: number;
  exposure: number;
  rimHex: string;
}

export const SCENE_THEMES: Record<ThemeId, SceneThemePalette> = {
  obsidian: {
    id: 'obsidian',
    name: 'Atelier Obsidian',
    subtitle: 'Charcoal plaster & walnut',
    backgroundHex: '#121316',
    fogHex: '#121316',
    plasterBase: '#1b1d21',
    plasterNoise: '#25282e',
    slatBase: '#4d3a2c',
    slatGrain: '#332419',
    slatOrientation: 'vertical',
    floorBase: '#1a1b20',
    floorVein: '#272930',
    ceilingBase: '#16181c',
    bezelHex: '#31333a',
    shelfHex: '#25272d',
    monolithHex: '#d9d2c5',
    brassHex: '#c99c58',
    ringHex: '#9cb0c2',
    coveLightHex: '#f5e6d0',
    keyLightHex: '#fff0dc',
    keyLightIntensity: 2.3,
    ambientHex: '#b8c4d4',
    ambientIntensity: 0.65,
    gazeLightHex: '#f0cfa0',
    gazeLightIntensity: 0.85,
    shadowPlaneColor: '#050608',
    shadowPlaneOpacity: 0.42,
    exposure: 1.08,
    rimHex: '#c99c58',
  },
  nordic: {
    id: 'nordic',
    name: 'Nordic Studio',
    subtitle: 'Limestone & pale oak',
    backgroundHex: '#e2ddd3',
    fogHex: '#e2ddd3',
    plasterBase: '#e8e3d9',
    plasterNoise: '#d8d2c6',
    slatBase: '#c8b295',
    slatGrain: '#a99173',
    slatOrientation: 'vertical',
    floorBase: '#d6d0c4',
    floorVein: '#c4bdb0',
    ceilingBase: '#ede9e1',
    bezelHex: '#b6afa2',
    shelfHex: '#c4b197',
    monolithHex: '#2f3237',
    brassHex: '#b25a3a',
    ringHex: '#6c8090',
    coveLightHex: '#fff8ec',
    keyLightHex: '#fffaf2',
    keyLightIntensity: 2.5,
    ambientHex: '#ffffff',
    ambientIntensity: 0.95,
    gazeLightHex: '#f2c8aa',
    gazeLightIntensity: 0.4,
    shadowPlaneColor: '#4c463c',
    shadowPlaneOpacity: 0.16,
    exposure: 1.02,
    rimHex: '#b25a3a',
  },
  observatory: {
    id: 'observatory',
    name: 'Observatory Dusk',
    subtitle: 'Marine slate & brushed brass',
    backgroundHex: '#0d141c',
    fogHex: '#0d141c',
    plasterBase: '#131d28',
    plasterNoise: '#1c2a3a',
    slatBase: '#223244',
    slatGrain: '#15202d',
    slatOrientation: 'horizontal',
    floorBase: '#101822',
    floorVein: '#1b2836',
    ceilingBase: '#0f1720',
    bezelHex: '#2a3a4c',
    shelfHex: '#1b2735',
    monolithHex: '#cfd7e0',
    brassHex: '#dfb177',
    ringHex: '#7fa1be',
    coveLightHex: '#cfe0f0',
    keyLightHex: '#dbe9f7',
    keyLightIntensity: 2.2,
    ambientHex: '#7d9ab8',
    ambientIntensity: 0.62,
    gazeLightHex: '#dfb177',
    gazeLightIntensity: 0.95,
    shadowPlaneColor: '#04080d',
    shadowPlaneOpacity: 0.48,
    exposure: 1.1,
    rimHex: '#dfb177',
  },
};
