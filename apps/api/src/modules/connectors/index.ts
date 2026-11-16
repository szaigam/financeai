import type { Plugin } from '../../plugin.js';
import { ConnectorsController, ConnectorsService, FeedsController } from './connectors.js';
import { ConnectorWebhooksService, WebhooksController } from './webhooks.controller.js';

const plugin: Plugin = {
  name: 'connectors',
  controllers: [ConnectorsController, FeedsController, WebhooksController],
  providers: [ConnectorsService, ConnectorWebhooksService],
};

export default plugin;
