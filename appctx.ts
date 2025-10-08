import React from 'react';

export interface AppContextInterface {
  name: string;
  author: string;
  url: string;
}

export const AppCtx = React.createContext<AppContextInterface | null>(null);
