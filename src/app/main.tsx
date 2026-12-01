import { render } from 'preact';
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import { useRoute } from './router';
import { Gallery } from './screens/Gallery';

function App() {
  useRoute();
  return <Gallery />;
}

render(<App />, document.getElementById('app')!);
