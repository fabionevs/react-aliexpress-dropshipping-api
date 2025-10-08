import React from 'react';
import { render } from 'react-dom';
import Hello from './Hello';
import PostInfo from './PostInfo';
import './style.css';
// import * as React from "react";
import { AppCtx, AppContextInterface } from './appctx';
// Provider in your app
import ProductView from './ProductView';

const sampleAppContext: AppContextInterface = {
  name: 'Using React Context in a Typescript App',
  author: 'thehappybug',
  url: 'http://www.example.com',
};

export const App = () => {
  return (
    <AppCtx.Provider value={sampleAppContext}>
      <ProductView
        productId="1005001349253243"
        apiBase="http://localhost:3000"
        defaults={{ country: 'BR', currency: 'BRL', lang: 'PT', qty: 1 }}
      />
    </AppCtx.Provider>
  );
};

// Consume in your app

render(<App />, document.getElementById('root'));
