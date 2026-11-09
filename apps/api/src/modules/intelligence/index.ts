import type { Plugin } from '../../plugin.js';
import { AutomationController, AutomationService, WorkspaceController } from './automation.js';
import { CopilotController, CopilotService } from './copilot.js';

const plugin: Plugin = {
  name: 'intelligence',
  controllers: [CopilotController, AutomationController, WorkspaceController],
  providers: [CopilotService, AutomationService],
};

export default plugin;
