import type { Theme } from 'vitepress';
import DefaultTheme from 'vitepress/theme';
import Layout from './Layout.vue';
import Parallel from './components/Parallel.vue';
import LanguageToggle from './components/LanguageToggle.vue';
import DictSearch from './components/DictSearch.vue';
import './style.css';

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ app }) {
    app.component('Parallel', Parallel);
    app.component('LanguageToggle', LanguageToggle);
    app.component('DictSearch', DictSearch);
  },
} satisfies Theme;
