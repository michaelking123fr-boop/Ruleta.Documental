export type VideoFormat = '9:16' | '16:9';

export interface ArchiveCase {
  id: string;
  code: string;
  name: string;
  meta: string;
  fact: string;
  searchHint: string;
}

export const ARCHIVE_CASES: ArchiveCase[] = [
  {
    id: 'la-llorona',
    code: 'EXP. 01',
    name: 'La Llorona',
    meta: '1519–presente · México e Hispanoamérica',
    fact: 'Crónica documentada desde Tenochtitlán en 1519 sobre un llanto nocturno escuchado junto a ríos y lagos.',
    searchHint: 'La Llorona vintage illustration engraving public domain',
  },
  {
    id: 'el-silbon',
    code: 'EXP. 02',
    name: 'El Silbón',
    meta: 'Siglo XIX · Los Llanos, Venezuela y Colombia',
    fact: 'Tradición oral llanera sobre un espectro errante cuyo silbido agudo, según el relato, suena cerca cuando en realidad está lejos.',
    searchHint: 'tall hat silhouette fog forest public domain',
  },
  {
    id: 'el-hombre-polilla',
    code: 'EXP. 03',
    name: 'El Hombre Polilla',
    meta: '1966–1967 · Point Pleasant, EE. UU.',
    fact: 'Vecinos reportaron avistamientos de una figura alada de ojos rojos meses antes del colapso del Silver Bridge en diciembre de 1967.',
    searchHint: 'Silver Bridge 1967 public domain',
  },
  {
    id: 'isla-de-las-munecas',
    code: 'EXP. 04',
    name: 'La Isla de las Muñecas',
    meta: 'c. 1950 · Xochimilco, Ciudad de México',
    fact: 'Durante décadas, Julián Santana Barrera colgó cientos de muñecas deterioradas en los árboles de esta chinampa de Xochimilco.',
    searchHint: 'Isla de las Munecas Xochimilco Wikimedia Commons',
  },
  {
    id: 'mary-celeste',
    code: 'EXP. 05',
    name: 'El Barco Mary Celeste',
    meta: '4 de diciembre de 1872 · Océano Atlántico',
    fact: 'Hallado a la deriva cerca de las Azores con su carga intacta, pero sin rastro del capitán ni de las otras nueve personas a bordo.',
    searchHint: 'Mary Celeste ship painting engraving public domain',
  },
  {
    id: 'colonia-roanoke',
    code: 'EXP. 06',
    name: 'La Colonia Roanoke',
    meta: '1590 · Carolina del Norte, EE. UU.',
    fact: 'Al volver tras tres años, John White encontró el asentamiento desierto y solo la palabra «CROATOAN» tallada en un poste.',
    searchHint: 'Roanoke Colony Croatoan engraving map public domain',
  },
  {
    id: 'puente-overtoun',
    code: 'EXP. 07',
    name: 'El Puente Overtoun',
    meta: 'Desde los años 1950 · Dumbarton, Escocia',
    fact: 'Puente de piedra del siglo XIX conocido por los repetidos casos documentados de perros que saltaron desde su parapeto hacia el barranco.',
    searchHint: 'Overtoun Bridge Dumbarton Scotland Wikimedia Commons',
  },
];

export type SoundKey = 'tick' | 'ambience' | 'brake' | 'latch' | 'reveal' | 'stamp';

export interface SoundMeta {
  key: SoundKey;
  label: string;
  description: string;
  optional?: boolean;
  defaultEnabled: boolean;
}

export const SOUND_DEFS: SoundMeta[] = [
  {
    key: 'tick',
    label: 'Giro',
    description: 'Clic seco de ruleta antigua en cada ficha',
    defaultEnabled: true,
  },
  {
    key: 'ambience',
    label: 'Ambiente',
    description: 'Zumbido suave de proyector viejo',
    defaultEnabled: true,
  },
  {
    key: 'brake',
    label: 'Frenado',
    description: 'Crujido mecánico que se detiene',
    defaultEnabled: true,
  },
  {
    key: 'latch',
    label: 'Selección',
    description: 'Golpe de cierre metálico al fijar',
    defaultEnabled: true,
  },
  {
    key: 'reveal',
    label: 'Revelación',
    description: 'Impacto grave y seco al 75 %',
    defaultEnabled: true,
  },
  {
    key: 'stamp',
    label: 'Sello (opcional)',
    description: 'Sello sobre papel tras la revelación',
    optional: true,
    defaultEnabled: true,
  },
];

export interface SoundSlotState {
  enabled: boolean;
  fileName: string | null;
  buffer: AudioBuffer | null;
}

export type SoundMap = Record<SoundKey, SoundSlotState>;

export function createInitialSoundMap(): SoundMap {
  return SOUND_DEFS.reduce((acc, def) => {
    acc[def.key] = {
      enabled: def.defaultEnabled,
      fileName: null,
      buffer: null,
    };
    return acc;
  }, {} as SoundMap);
}
