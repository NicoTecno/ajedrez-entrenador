import { Suspense, lazy } from 'react';
import { Rail } from './components/Rail';
import AnalyzeView from './views/AnalyzeView';
import OpeningsView from './views/OpeningsView';
import TacticsView from './views/TacticsView';
import EndgamesView from './views/EndgamesView';
import CheckupView from './views/CheckupView';
import { useStore } from './store';

// El escáner trae ONNX Runtime (pesado): se carga sólo al abrirlo.
const ScannerView = lazy(() => import('./views/ScannerView'));

export default function App() {
  const view = useStore((s) => s.view);
  return (
    <div className="app-shell">
      <Rail />
      {view === 'analyze' ? <AnalyzeView /> : view === 'openings' ? <OpeningsView /> : view === 'tactics' ? <TacticsView /> : view === 'endgames' ? <EndgamesView /> : view === 'checkup' ? <CheckupView /> : <Suspense fallback={<main className="app-main" />}><ScannerView /></Suspense>}
    </div>
  );
}
