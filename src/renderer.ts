import { createApp } from 'vue';
import Antd from 'antdv-next';
import App from './App.vue';
import 'antdv-next/dist/reset.css';
import 'virtual:uno.css';
import './index.css';

createApp(App).use(Antd).mount('#app');
