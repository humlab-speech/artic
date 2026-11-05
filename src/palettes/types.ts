export interface PaletteKey {
	symbol: string;
	name: string;
	combining?: boolean;
}

export interface PaletteGroup {
	id: string;
	titleKey: string;
	/** Grid layout (e.g. place x manner); null = empty cell. */
	rows?: (PaletteKey | null)[][];
	/** Flat list of keys. */
	keys?: PaletteKey[];
}

export interface Palette {
	id: string;
	titleKey: string;
	groups: PaletteGroup[];
}
