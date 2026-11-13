import type { Plugin } from '../../plugin.js';
import { FormulasController } from './formulas.controller.js';
import {
  CalculationHistoryService,
  CalculationOrchestratorService,
  DependencyGraphService,
  FinancialInputService,
  FormulaRegistryService,
} from './formulas.service.js';

const plugin: Plugin = {
  name: 'formulas',
  controllers: [FormulasController],
  providers: [
    DependencyGraphService,
    FormulaRegistryService,
    FinancialInputService,
    CalculationOrchestratorService,
    CalculationHistoryService,
  ],
};

export default plugin;
