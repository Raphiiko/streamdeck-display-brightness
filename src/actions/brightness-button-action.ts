import streamDeck, {
  action,
  KeyDownEvent,
  SingletonAction,
  WillAppearEvent,
  WillDisappearEvent,
  DidReceiveSettingsEvent,
  SendToPluginEvent,
} from '@elgato/streamdeck';
import { Subscription } from 'rxjs';
import { BrightnessButtonSettings } from '../types/settings';
import { MonitorManager } from '../services/monitor-manager';
import { BrightnessStore } from '../services/brightness-store';
import { DEFAULT_OUTLINE_WHEN_DIM } from '../globals';
import { createBrightnessSvg, isHighBrightness } from './brightness-button-image';

interface KeyActionMethods {
  id: string;
  setImage(image: string): Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sendToPropertyInspector?(payload: any): Promise<void>;
}

@action({ UUID: 'co.raphii.streamdeck-display-brightness.button' })
export class BrightnessButtonAction extends SingletonAction<BrightnessButtonSettings> {
  private monitorManager = MonitorManager.getInstance();
  private brightnessStore = BrightnessStore.getInstance();
  private subscriptions = new Map<string, Subscription>();
  private cycleIndices = new Map<string, number>();

  override async onWillAppear(ev: WillAppearEvent<BrightnessButtonSettings>): Promise<void> {
    const settings = ev.payload.settings;
    this.setupBrightnessSubscription(ev, settings);
    await this.updateDisplay(ev, settings);
  }

  override onWillDisappear(ev: WillDisappearEvent<BrightnessButtonSettings>): void {
    const contextId = ev.action.id;
    const subscription = this.subscriptions.get(contextId);
    if (subscription) {
      subscription.unsubscribe();
      this.subscriptions.delete(contextId);
    }
    this.cycleIndices.delete(contextId);
  }

  override async onDidReceiveSettings(
    ev: DidReceiveSettingsEvent<BrightnessButtonSettings>
  ): Promise<void> {
    const settings = ev.payload.settings;
    this.setupBrightnessSubscription(ev, settings);
    await this.updateDisplay(ev, settings);
  }

  override async onKeyDown(ev: KeyDownEvent<BrightnessButtonSettings>): Promise<void> {
    const settings = ev.payload.settings;
    const monitorIds = settings.selectedMonitors ?? [];

    if (monitorIds.length === 0) {
      return;
    }

    const currentBrightness = await this.getCurrentBrightness(monitorIds);
    const newBrightness = this.calculateNewBrightness(ev.action.id, settings, currentBrightness);

    for (const monitorId of monitorIds) {
      this.brightnessStore.setVirtualBrightness(monitorId, newBrightness);
    }
  }

  override async onSendToPlugin(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ev: SendToPluginEvent<any, BrightnessButtonSettings>
  ): Promise<void> {
    const payload = ev.payload as { event: string };

    if (payload.event === 'getMonitors' || payload.event === 'refreshMonitors') {
      streamDeck.logger.info(`[ButtonAction] Received ${payload.event} request`);
      const monitors = this.monitorManager.getMonitors();
      streamDeck.logger.info(`[ButtonAction] Cached monitors: ${monitors.length}`);

      streamDeck.logger.info(
        `[ButtonAction] Sending monitorList to PI with ${monitors.length} monitors`
      );
      await streamDeck.ui.sendToPropertyInspector({
        event: 'monitorList',
        monitors: monitors.map((m) => ({
          id: m.id,
          name: m.name,
          brightness: m.brightness,
          available: m.available,
          backend: m.backend,
          runtimeIndex: m.runtimeIndex,
          serialNumber: m.serialNumber,
          modelName: m.modelName,
          manufacturerId: m.manufacturerId,
        })),
      });
      streamDeck.logger.info('[ButtonAction] monitorList sent to PI');
      return;
    }

    if (payload.event === 'exportMonitorDebugInfo') {
      streamDeck.logger.info('[ButtonAction] Preparing monitor debug export payload');
      await streamDeck.ui.sendToPropertyInspector({
        event: 'monitorDebugInfo',
        debugText: this.monitorManager.getDebugInfoText(),
      });
      streamDeck.logger.info('[ButtonAction] monitorDebugInfo sent to PI');
    }
  }

  private setupBrightnessSubscription(
    ev: { action: KeyActionMethods; payload: { settings: BrightnessButtonSettings } },
    settings: BrightnessButtonSettings
  ): void {
    const contextId = ev.action.id;

    const existingSubscription = this.subscriptions.get(contextId);
    if (existingSubscription) {
      existingSubscription.unsubscribe();
      this.subscriptions.delete(contextId);
    }

    const monitorIds = settings.selectedMonitors ?? [];

    if (monitorIds.length === 0) {
      void this.updateDisplayPlaceholder(ev);
      return;
    }

    const subscription = this.brightnessStore
      .getAverageVirtualBrightness$(monitorIds)
      .subscribe((brightness) => {
        void this.updateDisplayWithValue(ev, settings, brightness);
      });

    this.subscriptions.set(contextId, subscription);
  }

  private async getCurrentBrightness(monitorIds: string[]): Promise<number> {
    return new Promise((resolve) => {
      this.brightnessStore
        .getAverageVirtualBrightness$(monitorIds)
        .subscribe((brightness) => {
          resolve(brightness);
        })
        .unsubscribe();
    });
  }

  private calculateNewBrightness(
    contextId: string,
    settings: BrightnessButtonSettings,
    currentBrightness: number
  ): number {
    const mode = settings.operationMode ?? 'cycle';

    switch (mode) {
      case 'increase': {
        const stepSize = settings.stepSize ?? 10;
        return Math.min(100, currentBrightness + stepSize);
      }

      case 'decrease': {
        const stepSize = settings.stepSize ?? 10;
        return Math.max(0, currentBrightness - stepSize);
      }

      case 'set': {
        return settings.setValue ?? 100;
      }

      case 'toggle': {
        const value1 = settings.toggleValue1 ?? 0;
        const value2 = settings.toggleValue2 ?? 100;
        const dist1 = Math.abs(currentBrightness - value1);
        const dist2 = Math.abs(currentBrightness - value2);
        return dist1 > dist2 ? value1 : value2;
      }

      case 'cycle': {
        const values = settings.cycleValues ?? [0, 25, 50, 75, 100];
        if (values.length === 0) {
          return currentBrightness;
        }

        let currentIndex = this.cycleIndices.get(contextId) ?? -1;
        currentIndex = (currentIndex + 1) % values.length;
        this.cycleIndices.set(contextId, currentIndex);

        return values[currentIndex];
      }

      default:
        return currentBrightness;
    }
  }

  private async updateDisplay(
    ev: { action: KeyActionMethods; payload: { settings: BrightnessButtonSettings } },
    settings: BrightnessButtonSettings
  ): Promise<void> {
    const monitorIds = settings.selectedMonitors ?? [];

    if (monitorIds.length === 0) {
      await this.updateDisplayPlaceholder(ev);
      return;
    }

    const brightness = await this.getCurrentBrightness(monitorIds);
    await this.updateDisplayWithValue(ev, settings, brightness);
  }

  private async updateDisplayPlaceholder(ev: { action: KeyActionMethods }): Promise<void> {
    const size = 144;
    const fontSize = 20;
    const lineHeight = 24;

    const svg = `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#000000" rx="0"/>
      <text x="${size / 2}" y="${size / 2 - lineHeight / 2}" text-anchor="middle" dominant-baseline="middle"
            font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="normal"
            fill="#888888">Select</text>
      <text x="${size / 2}" y="${size / 2 + lineHeight / 2}" text-anchor="middle" dominant-baseline="middle"
            font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="normal"
            fill="#888888">Monitor</text>
    </svg>`;

    const imageData = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
    await ev.action.setImage(imageData);
  }

  private async updateDisplayWithValue(
    ev: { action: KeyActionMethods; payload: { settings: BrightnessButtonSettings } },
    settings: BrightnessButtonSettings,
    brightness: number
  ): Promise<void> {
    const percentage = Math.round(brightness);
    const outlineWhenDim = settings.outlineWhenDim ?? DEFAULT_OUTLINE_WHEN_DIM;
    const outlined = outlineWhenDim && !isHighBrightness(settings, percentage);
    const svg = createBrightnessSvg(percentage, outlined);
    await ev.action.setImage(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
  }
}
