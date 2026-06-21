import { Routes, Route, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import Dashboard from './pages/Dashboard';
import NewOffer from './pages/NewOffer';
import PriceList from './pages/PriceList';
import Clients from './pages/Clients';

function AppRoutes() {
  const location = useLocation();
  const [key, setKey] = useState(0);

  useEffect(() => {
    setKey(k => k + 1);
  }, [location.pathname]);

  return (
    <ErrorBoundary key={key}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/new" element={<NewOffer />} />
        <Route path="/edit/:id" element={<NewOffer />} />
        <Route path="/prices" element={<PriceList />} />
        <Route path="/clients" element={<Clients />} />
      </Routes>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <Layout>
      <AppRoutes />
    </Layout>
  );
}
