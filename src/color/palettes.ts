export interface Palette {
  id: string;
  name: string;
  colors: string[];
  /** Built-in palettes keep their original so edits can be reset. */
  builtin?: boolean;
  original?: string[];
}

/** 28 colours = two rows of 14, the classic paint colour box. */
export const BUILTIN_PALETTES: Palette[] = [
  {
    id: 'wide',
    name: 'WIDE',
    colors: [
      '#1B1B1E', '#5B2A86', '#2E3F9E', '#1F6FB2', '#14A0A0', '#1E8A4C', '#7FB236',
      '#F2D21B', '#F59A1B', '#E5531A', '#D7263D', '#B0306A', '#8C5A3C', '#C9B79C',
      '#F7F4EA', '#B79BD6', '#8EA2E8', '#7EC4F0', '#7FE0D0', '#8ED6A1', '#CBE58A',
      '#FBEA8C', '#FBC98A', '#F6A27E', '#F28B97', '#E79BC3', '#C79A7E', '#6E6A64',
    ],
  },
  {
    id: 'classic',
    name: 'CLASSIC',
    colors: [
      '#000000', '#808080', '#800000', '#808000', '#008000', '#008080', '#000080',
      '#800080', '#808040', '#004040', '#0080FF', '#004080', '#8000FF', '#804000',
      '#FFFFFF', '#C0C0C0', '#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF',
      '#FF00FF', '#FFFF80', '#00FF80', '#80FFFF', '#8080FF', '#FF0080', '#FF8040',
    ],
  },
  {
    id: 'grey',
    name: 'GREY',
    colors: Array.from({ length: 28 }, (_, i) => {
      const v = Math.round((i / 27) * 255);
      const h = v.toString(16).padStart(2, '0').toUpperCase();
      return `#${h}${h}${h}`;
    }),
  },
  {
    id: 'panel',
    name: 'PANEL',
    colors: [
      '#0D0C0A', '#1C1A16', '#2D3237', '#3B372F', '#4A443A', '#6B6455', '#8F8774',
      '#B4AC94', '#D6CFB4', '#ECE6CC', '#F7F3E3', '#C7A25A', '#62BD8B', '#7CC7B6',
      '#E3241B', '#C4524B', '#9A3B2E', '#5E2A22', '#A8873E', '#7A6230', '#3E7C5C',
      '#2C5A46', '#4F8F86', '#2B5751', '#5A6670', '#8D99A3', '#C9D1D6', '#FFFFFF',
    ],
  },
  {
    id: 'riso',
    name: 'RISO',
    colors: [
      '#000000', '#FF48B0', '#FFE800', '#0078BF', '#00A95C', '#FF6C2F', '#765BA7',
      '#F15060', '#3D5588', '#5EC8E5', '#E45D50', '#00838A', '#FFB511', '#9D7AD2',
      '#FFFFFF', '#FFB3DB', '#FFF57F', '#7FBBDF', '#7FD4AD', '#FFB597', '#BAADD3',
      '#F8A7AF', '#9EAAC3', '#AEE3F2', '#F1AEA7', '#7FC1C4', '#FFDA88', '#CEBCE8',
    ],
  },
  {
    id: 'mud',
    name: 'MUD',
    colors: [
      '#16120E', '#2B211A', '#43332A', '#5C4636', '#776050', '#937C67', '#B19B83',
      '#CDBBA2', '#E8DCC6', '#3B4A3A', '#5D7056', '#8A9A73', '#A65E3B', '#C98A54',
      '#F4EBDD', '#D9C8A9', '#B9A07A', '#8A6F4E', '#5A4532', '#2F3B44', '#4E6372',
      '#7A93A1', '#A9BAC1', '#7B2D26', '#B04A35', '#D9A441', '#E9C77B', '#FAF3E6',
    ],
  },
];

export function clonePalettes(): Palette[] {
  return BUILTIN_PALETTES.map((p) => ({ ...p, colors: [...p.colors], builtin: true, original: [...p.colors] }));
}
