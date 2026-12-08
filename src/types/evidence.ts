export interface FeedsConfig {
    interval_minutes: number;
    retention_days: number;
    feeds: Feed[];
}

export interface Feed {
    id: string;
    name: string;
    channel: string;
    language: string;
    region: "us" | "eu" | "global";
    url: string;
}

export interface NarrativesConfig {
    model: string;
    window_days: number;
    clusters: number;
    min_events: number;
    duplicate_threshold: number;
    duplicate_hours: number;
    novelty_days: number;
    novelty_floor: number;
    topic_threshold: number;
    topics: Topic[];
}

export interface Topic {
    id: string;
    label: string;
    channel: string;
    description: string;
}

export interface DocumentRow {
    id: string;
    published: string;
    feed: string;
    channel: string;
    language: string;
    title: string;
    summary: string;
    url: string;
    novelty: number | null;
    topic: string | null;
}

export interface EvidenceItem {
    id: string;
    published: string;
    feed: string;
    channel: string;
    language: string;
    title: string;
    summary: string;
    url: string;
    novelty: number | null;
    featureChannel: string | null;
}

export interface NarrativeCluster {
    id: number;
    label: string;
    share: number;
    articles: number;
    events: number;
    novelty: number;
    x: number;
    y: number;
    headlines: { title: string; channel: string; url: string }[];
}

export interface NarrativeMap {
    articles: number;
    events: number;
    sources: number;
    since: string;
    needed: number;
    clusters: NarrativeCluster[];
    edges: [number, number][];
}