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
  holoAccentHex: string;
  holoSecondaryHex: string;
  isLightTheme: boolean;
  beamOpacity: number;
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
    name: 'Holo Cyan',
    subtitle: 'Optical void & luminous cyan',
    backgroundHex: '#040a12',
    fogHex: '#040a12',
    plasterBase: '#071422',
    plasterNoise: '#0e253b',
    slatBase: '#0e1f30',
    slatGrain: '#1a3854',
    slatOrientation: 'vertical',
    floorBase: '#05101b',
    floorVein: '#112c44',
    ceilingBase: '#040c16',
    bezelHex: '#173752',
    shelfHex: '#0b1e30',
    monolithHex: '#143954',
    brassHex: '#38e8ff',
    ringHex: '#7cf6ff',
    holoAccentHex: '#38e8ff',
    holoSecondaryHex: '#14b8a6',
    isLightTheme: false,
    beamOpacity: 0.14,
    coveLightHex: '#7cf6ff',
    keyLightHex: '#b8f4ff',
    keyLightIntensity: 1.9,
    ambientHex: '#6ebad4',
    ambientIntensity: 0.72,
    gazeLightHex: '#38e8ff',
    gazeLightIntensity: 1.15,
    shadowPlaneColor: '#38e8ff',
    shadowPlaneOpacity: 0.18,
    exposure: 1.14,
    rimHex: '#38e8ff',
  },
  nordic: {
    id: 'nordic',
    name: 'Prism Light',
    subtitle: 'Frosted pearl & cobalt-cyan',
    backgroundHex: '#dbe7f0',
    fogHex: '#dbe7f0',
    plasterBase: '#e6f0f7',
    plasterNoise: '#cfe0ed',
    slatBase: '#b7d0e1',
    slatGrain: '#96b7cc',
    slatOrientation: 'vertical',
    floorBase: '#d4e3ee',
    floorVein: '#adc8dc',
    ceilingBase: '#eef5fa',
    bezelHex: '#84a9c2',
    shelfHex: '#b3cce0',
    monolithHex: '#1e4664',
    brassHex: '#0284c7',
    ringHex: '#0ea5e9',
    holoAccentHex: '#0284c7',
    holoSecondaryHex: '#0d9488',
    isLightTheme: true,
    beamOpacity: 0.09,
    coveLightHex: '#dff4ff',
    keyLightHex: '#f8fcff',
    keyLightIntensity: 2.25,
    ambientHex: '#ffffff',
    ambientIntensity: 0.92,
    gazeLightHex: '#38bdf8',
    gazeLightIntensity: 0.55,
    shadowPlaneColor: '#0c3a5c',
    shadowPlaneOpacity: 0.14,
    exposure: 1.04,
    rimHex: '#0284c7',
  },
  observatory: {
    id: 'observatory',
    name: 'Solar Holo',
    subtitle: 'Aerospace navy & amber holo',
    backgroundHex: '#050b14',
    fogHex: '#050b14',
    plasterBase: '#0a1524',
    plasterNoise: '#12243b',
    slatBase: '#122337',
    slatGrain: '#223b56',
    slatOrientation: 'horizontal',
    floorBase: '#07111e',
    floorVein: '#162b42',
    ceilingBase: '#060d18',
    bezelHex: '#2f3d4d',
    shelfHex: '#122133',
    monolithHex: '#22384f',
    brassHex: '#f5b95b',
    ringHex: '#56d4ff',
    holoAccentHex: '#f5b95b',
    holoSecondaryHex: '#56d4ff',
    isLightTheme: false,
    beamOpacity: 0.13,
    coveLightHex: '#ffe0a8',
    keyLightHex: '#ffe4b8',
    keyLightIntensity: 1.95,
    ambientHex: '#7fa8cf',
    ambientIntensity: 0.68,
    gazeLightHex: '#f5b95b',
    gazeLightIntensity: 1.15,
    shadowPlaneColor: '#f5b95b',
    shadowPlaneOpacity: 0.16,
    exposure: 1.12,
    rimHex: '#f5b95b',
  },
};
