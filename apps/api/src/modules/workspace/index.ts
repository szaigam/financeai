import type { Plugin } from '../../plugin.js';
import { DashboardLayoutController, DashboardLayoutService } from './dashboard.js';
import { NavigationPreferencesController, NavigationPreferencesService } from './navigation.js';
import { TasksController, WorkspaceOverviewController, WorkspaceService } from './workspace.js';

const plugin: Plugin = {
  name: 'workspace',
  controllers: [TasksController, WorkspaceOverviewController, DashboardLayoutController, NavigationPreferencesController],
  providers: [WorkspaceService, DashboardLayoutService, NavigationPreferencesService],
};

export default plugin;
