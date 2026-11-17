import type { Plugin } from '../../plugin.js';
import { AccountMappingsController } from './mappings.controller.js';
import { ClientsController, StatementsController, StatementsService } from './statements.js';

const plugin: Plugin = {
  name: 'statements',
  controllers: [StatementsController, ClientsController, AccountMappingsController],
  providers: [StatementsService],
};

export default plugin;
