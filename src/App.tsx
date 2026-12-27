import { HashRouter, Link, Route, Routes } from 'react-router-dom';
import { CircleAlert } from 'lucide-react';
import { ToastProvider } from './components/Toast';
import { InstallProvider } from './components/InstallApp';
import { Layout } from './components/Layout';
import { EmptyState } from './components/ui';
import { HomePage } from './pages/HomePage';
import { QuestionBankPage } from './pages/QuestionBankPage';
import { ImportPage } from './pages/ImportPage';
import { PracticeSetupPage } from './pages/PracticeSetupPage';
import { PracticeSessionPage } from './pages/PracticeSessionPage';
import { PracticeResultPage } from './pages/PracticeResultPage';
import { WrongBookPage } from './pages/WrongBookPage';
import { PapersPage } from './pages/PapersPage';
import { PaperDetailPage } from './pages/PaperDetailPage';
import { DataPage } from './pages/DataPage';
import { PrintPaperPage, PrintWrongBookPage } from './pages/PrintPage';

function NotFoundPage() {
  return (
    <div className="page">
      <section className="card">
        <EmptyState
          icon={<CircleAlert size={32} aria-hidden="true" />}
          title="这条小路没有通向任何地方"
          description="你访问的页面不存在，或者已经被移走了。回到学习首页，继续今天的进度。"
          action={
            <Link to="/" className="btn btn-primary">
              回到学习首页
            </Link>
          }
        />
      </section>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <InstallProvider>
        <HashRouter>
          <Routes>
            <Route path="/print/wrong" element={<PrintWrongBookPage />} />
            <Route path="/print/paper/:paperId" element={<PrintPaperPage />} />
            <Route element={<Layout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/bank" element={<QuestionBankPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/practice" element={<PracticeSetupPage />} />
              <Route path="/practice/session/:sessionId" element={<PracticeSessionPage />} />
              <Route path="/practice/result/:sessionId" element={<PracticeResultPage />} />
              <Route path="/wrong" element={<WrongBookPage />} />
              <Route path="/papers" element={<PapersPage />} />
              <Route path="/papers/:paperId" element={<PaperDetailPage />} />
              <Route path="/data" element={<DataPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </HashRouter>
      </InstallProvider>
    </ToastProvider>
  );
}
