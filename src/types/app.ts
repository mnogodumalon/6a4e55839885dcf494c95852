// AUTOMATICALLY GENERATED TYPES - DO NOT EDIT

export type LookupValue = { key: string; label: string };
export type GeoLocation = { lat: number; long: number; info?: string };

export type AttachmentType = 'file' | 'note' | 'url' | 'json';
export interface Attachment {
  id: string;
  type: AttachmentType;
  label: string | null;
  value: string | null;
  active: boolean;
  createdat?: string | null;
  updatedat?: string | null;
}

export interface AttachmentInput {
  type: AttachmentType;
  label?: string;
  value: string;
  active?: boolean;
}

export interface Wartungsarten {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    name_wartungsart?: string;
    beschreibung_wartungsart?: string;
    intervall_tage?: number;
    kategorie?: LookupValue;
  };
}

export interface Wartungsprotokolle {
  record_id: string;
  createdat: string;
  updatedat: string | null;
  fields: {
    bezeichnung?: string;
    wartungsart?: string; // applookup -> URL zu 'Wartungsarten' Record
    fahrzeug_objekt?: string;
    faelligkeitsdatum?: string; // Format: YYYY-MM-DD oder ISO String
    durchfuehrungsdatum?: string; // Format: YYYY-MM-DD oder ISO String
    status?: LookupValue;
    kosten?: number;
    werkstatt?: string;
    notizen?: string;
    beleg?: string;
  };
}

export const APP_IDS = {
  WARTUNGSARTEN: '6a4e5570ac044151905b7181',
  WARTUNGSPROTOKOLLE: '6a4e5572cfd48e7b0b4e08d9',
} as const;


export const LOOKUP_OPTIONS: Record<string, Record<string, {key: string, label: string}[]>> = {
  'wartungsarten': {
    kategorie: [{ key: "motorpflege", label: "Motorpflege" }, { key: "fahrwerk_reifen", label: "Fahrwerk & Reifen" }, { key: "karosserie_innenraum", label: "Karosserie & Innenraum" }, { key: "elektrik_elektronik", label: "Elektrik & Elektronik" }, { key: "sicherheit", label: "Sicherheit" }, { key: "sonstiges", label: "Sonstiges" }],
  },
  'wartungsprotokolle': {
    status: [{ key: "offen", label: "Offen" }, { key: "erledigt", label: "Erledigt" }, { key: "ueberfaellig", label: "Überfällig" }, { key: "in_bearbeitung", label: "In Bearbeitung" }],
  },
};

export const FIELD_TYPES: Record<string, Record<string, string>> = {
  'wartungsarten': {
    'name_wartungsart': 'string/text',
    'beschreibung_wartungsart': 'string/textarea',
    'intervall_tage': 'number',
    'kategorie': 'lookup/select',
  },
  'wartungsprotokolle': {
    'bezeichnung': 'string/text',
    'wartungsart': 'applookup/select',
    'fahrzeug_objekt': 'string/text',
    'faelligkeitsdatum': 'date/date',
    'durchfuehrungsdatum': 'date/date',
    'status': 'lookup/radio',
    'kosten': 'number',
    'werkstatt': 'string/text',
    'notizen': 'string/textarea',
    'beleg': 'file',
  },
};

export const HUB_TOPOLOGY: Record<string, { field: string; entity: string }[]> = {
};

type StripLookup<T> = {
  [K in keyof T]: T[K] extends LookupValue | undefined ? string | LookupValue | undefined
    : T[K] extends LookupValue[] | undefined ? string[] | LookupValue[] | undefined
    : T[K];
};

// Helper Types for creating new records (lookup fields as plain strings for API)
export type CreateWartungsarten = StripLookup<Wartungsarten['fields']>;
export type CreateWartungsprotokolle = StripLookup<Wartungsprotokolle['fields']>;