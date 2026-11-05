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
	/** i18n keys of the grid's column headers, one per column. */
	colHeaders?: string[];
	/** i18n keys of the grid's row headers, one per row. */
	rowHeaders?: string[];
	/** Flat list of keys. */
	keys?: PaletteKey[];
}

export interface Palette {
	id: string;
	titleKey: string;
	groups: PaletteGroup[];
}
