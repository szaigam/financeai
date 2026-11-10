import type { Plugin } from '../../plugin.js';
import { WorkflowsController, WorkflowsService } from './workflows.js';

const plugin: Plugin = {
  name: 'workflows',
  controllers: [WorkflowsController],
  providers: [WorkflowsService],
};

export default plugin;
