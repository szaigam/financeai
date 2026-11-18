'use client';

import type { LucideIcon } from 'lucide-react';
import { createContext, type ReactNode, useContext } from 'react';
import type { Module } from './context';

/**
 * The menu item the current page belongs to, as the shell resolved it from the database menu (modules table). Page
 * headers read it so a page's title, description and icon are always the ones in the menu, never a second copy.
 */
export interface MenuPage {
  page: Module | null;
  group: Module | null;
  /** The group's icon, named in the database. */
  icon: LucideIcon | null;
  /** True below a menu address (/investment-banking/deals/123): the page names the record itself. */
  deeper: boolean;
  /** Shown under the page header of a menu page: its configured KPI cards (module_metrics). */
  afterHeader?: ReactNode;
}

export const MenuPageContext = createContext<MenuPage>({ page: null, group: null, icon: null, deeper: false });

export const useMenuPage = () => useContext(MenuPageContext);
