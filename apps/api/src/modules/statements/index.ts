import type { Plugin } from '../../plugin.js';
import { ClientsController, StatementsController, StatementsService } from './statements.js';

const plugin: Plugin = {
  name: 'statements',
  controllers: [StatementsController, ClientsController],
  providers: [StatementsService],
};

export default plugin;
