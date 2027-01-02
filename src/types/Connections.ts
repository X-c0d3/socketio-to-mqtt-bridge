// Everything the bridge connects to. All values are text; an empty one is not stored, so its default counts.
export interface Connections {
  socketUrl: string;
  socketEvent: string;
  mqttBroker: string;
  mqttUsername: string;
  mqttPassword: string;
  mqttTopicBase: string;
  teslaMateUrl: string;
  teslaMateTopic: string;
  wallConnectorUrl: string;
  teslaClientId: string;
  teslaClientSecret: string;
  teslaVin: string;
  teslaProxyBase: string;
  teslaApiBase: string;
  teslaOauthBase: string;
  teslaTokenRenewal: string; // 'on' or 'off' (default); on for one machine only, because a refresh token works once
  telegramApiKey: string;
  telegramChatId: string;
  osrmUrl: string;
  osrmTimeoutMs: string;
  osrmMaxSnapMeters: string;
}
export type ConnectionKey = keyof Connections;

// As stored in settings.json, with the scrypt hash of the web password.
export type StoredConnections = Partial<Connections> & { webPasswordHash?: string };

// For the web UI: secrets are never sent, only whether they are set.
export interface ConnectionsView {
  values: Partial<Connections>;
  defaults: Partial<Connections>;
  secretsSet: ConnectionKey[];
}

export const CONNECTION_TESTS = ['socket', 'mqtt', 'teslaMate', 'wallConnector', 'telegram', 'osrm'] as const;
export type ConnectionTest = (typeof CONNECTION_TESTS)[number];
export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  devices?: string[]; // names seen on the Socket.IO server
}

export interface SetupState {
  missing: ConnectionKey[]; // required values; the bridge has nothing to do without them
  passwordSet: boolean;
  tokenFile: boolean; // data/token.json with the Tesla tokens exists
}
