import { render } from 'solid-js/web';
import '@fontsource-variable/tasa-orbiter';
import './styles/fonts.css';
import './styles/app.css';
import { App } from './ui/App';

render(() => <App />, document.getElementById('root')!);
