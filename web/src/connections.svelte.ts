import type { ConnectionKey, Connections, ConnectionsView, ConnectionTest } from '../../src/types/Connections';
import { loadConnections, saveConnections } from './bridge.svelte';
import { t, type Phrase } from './i18n.svelte';
import type { IconName } from './Icon.svelte';

export interface ConnectionField {
  key: ConnectionKey;
  label: Phrase;
  help: Phrase;
  example?: string;
  required?: boolean;
  secret?: boolean;
  toggle?: boolean; // 'on' or 'off'
}
export type SectionId = 'socket' | 'mqtt' | 'car' | 'charger' | 'fleet' | 'telegram' | 'osrm';
export interface ConnectionSection {
  id: SectionId;
  title: Phrase;
  hint: Phrase;
  icon: IconName;
  test?: ConnectionTest;
  testLabel?: Phrase;
  fields: ConnectionField[];
}

export const SECTIONS: ConnectionSection[] = [
  { id: 'socket', title: 'Socket.IO server', hint: 'Passes on the data of your devices', icon: 'socket', test: 'socket', fields: [
    { key: 'socketUrl', label: 'Server address', help: 'Address and port of the Socket.IO server that your devices send to', example: 'http://192.168.1.10:4000', required: true },
    { key: 'socketEvent', label: 'Event name', help: 'Name of the event that carries the readings, as set on that server; upper and lower case count', example: 'ESP', required: true },
  ] },
  { id: 'mqtt', title: 'MQTT broker', hint: 'Where the readings are published, for example for Home Assistant', icon: 'broker', test: 'mqtt', fields: [
    { key: 'mqttBroker', label: 'Broker address', help: 'The broker that Home Assistant uses; the port is usually 1883', example: 'mqtt://192.168.1.11:1883', required: true },
    { key: 'mqttUsername', label: 'User name', help: 'The MQTT user on the broker; leave it empty if it needs no login' },
    { key: 'mqttPassword', label: 'Password', help: 'The password of that MQTT user', secret: true },
    { key: 'mqttTopicBase', label: 'Topic prefix', help: 'Start of every topic; a device is published to prefix/device name/state', example: 'home/esp32', required: true },
  ] },
  { id: 'car', title: 'TeslaMate', hint: 'Position, battery level and state of the car', icon: 'car', test: 'teslaMate', fields: [
    { key: 'teslaMateUrl', label: 'TeslaMate address', help: 'The TeslaMate web page, usually on port 4000; not Grafana', example: 'http://192.168.1.13:4000' },
    { key: 'teslaMateTopic', label: 'TeslaMate topic', help: 'Shows each door and window, if TeslaMate uses the same broker. The number is the car in TeslaMate, 1 for the first' },
  ] },
  { id: 'charger', title: 'Wall Connector', hint: 'Charging current and voltage', icon: 'charger', test: 'wallConnector', fields: [
    { key: 'wallConnectorUrl', label: 'Wall Connector address', help: 'IP address of the Wall Connector (Gen 3) in your network; the router lists it', example: 'http://192.168.1.12' },
  ] },
  { id: 'fleet', title: 'Tesla Fleet API', hint: 'Sends the charging current to the car', icon: 'key', fields: [
    { key: 'teslaClientId', label: 'Client ID', help: 'From your application on developer.tesla.com' },
    { key: 'teslaClientSecret', label: 'Client secret', help: 'Shown beside the Client ID on developer.tesla.com', secret: true },
    { key: 'teslaVin', label: 'VIN', help: 'The 17 characters of the car, in the Tesla app at the bottom of the page or under Software on its screen' },
    { key: 'teslaProxyBase', label: 'Command proxy address', help: 'Your own Tesla vehicle-command proxy, which signs the commands', example: 'https://192.168.1.14:4443' },
    { key: 'teslaApiBase', label: 'Fleet API address', help: 'Tesla server for Asia-Pacific and North America. For Europe, replace na with eu' },
    { key: 'teslaOauthBase', label: 'Login address', help: 'Tesla server that renews the token; leave it as it is' },
    { key: 'teslaTokenRenewal', label: 'Renew the Tesla token', help: 'Turn it on for one machine only, usually the server. While it is off, charging commands stop when the token expires; on two machines, both lose access', toggle: true },
  ] },
  { id: 'telegram', title: 'Telegram', hint: 'Notifications on your phone', icon: 'bell', test: 'telegram', testLabel: 'Send a test message', fields: [
    { key: 'telegramApiKey', label: 'Bot token', help: 'Send /newbot to @BotFather in Telegram, and it gives you the token', secret: true },
    { key: 'telegramChatId', label: 'Chat ID', help: 'Number of the chat that gets the messages; @userinfobot tells you yours. First send your bot any message', example: '123456789' },
  ] },
  { id: 'osrm', title: 'Road distance (OSRM)', hint: 'Without it the distance is a straight line', icon: 'road', test: 'osrm', fields: [
    { key: 'osrmUrl', label: 'OSRM address', help: 'Your own OSRM server, see the README. With Docker, use the IP address of the machine, not localhost' },
    { key: 'osrmTimeoutMs', label: 'Longest wait (ms)', help: 'After this time without an answer, the straight line is used' },
    { key: 'osrmMaxSnapMeters', label: 'Farthest road (m)', help: 'A car farther than this from any road counts as outside the map' },
  ] },
];
const FIELDS = SECTIONS.flatMap((section) => section.fields);

type Values = Record<ConnectionKey, string>;

// The values being edited. An empty secret means unchanged, because the page never gets the saved one.
export class ConnectionEditor {
  view = $state<ConnectionsView | null>(null);
  form = $state({} as Values);
  removed = $state<ConnectionKey[]>([]); // secrets to delete
  error = $state('');

  async load(): Promise<void> {
    const answer = await loadConnections();
    if ('error' in answer) this.error = answer.error;
    else this.show(answer);
  }

  private show(view: ConnectionsView): void {
    this.view = view;
    this.error = '';
    this.reset();
  }

  private saved(key: ConnectionKey): string {
    return this.view?.values[key] ?? this.view?.defaults[key] ?? '';
  }

  reset(): void {
    this.form = Object.fromEntries(FIELDS.map(({ key }) => [key, this.saved(key)])) as Values;
    this.removed = [];
  }

  isSet(key: ConnectionKey): boolean {
    return !!this.view?.secretsSet.includes(key) && !this.removed.includes(key);
  }

  get changes(): Partial<Connections> {
    if (!this.view) return {};
    const changes: Partial<Connections> = {};
    for (const { key } of FIELDS) if (this.form[key] !== this.saved(key)) changes[key] = this.form[key];
    for (const key of this.removed) changes[key] ??= '';
    return changes;
  }

  // Returns an error message, or null on success.
  async save(): Promise<string | null> {
    const answer = await saveConnections(this.changes);
    if ('error' in answer) {
      // The bridge names the setting; the page shows its label.
      return answer.error.replace(/"(\w+)"/, (match, name) => {
        const field = FIELDS.find(({ key }) => key === name);
        return field ? `${t(field.label)}:` : match;
      });
    }
    this.show(answer);
    return null;
  }
}
