import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/dashboard";
import LtvPage from "@/pages/ltv";
import LinePage from "@/pages/line";
import LinyFlowPage from "@/pages/liny-flow";
import LinyCohortsPage from "@/pages/liny-cohorts";
import LtvOptoutsPage from "@/pages/ltv-optouts";
import EfoPage from "@/pages/efo";
import CampaignsPage from "@/pages/campaigns";
import SettingsPage from "@/pages/settings";
import Layout from "@/components/Layout";
import AuthGate from "@/components/AuthGate";
import { useEffect } from "react";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: false,
    },
  },
});

function Router() {
  return (
    <Layout>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/ltv" component={LtvPage} />
        <Route path="/line" component={LinePage} />
        <Route path="/line/flow" component={LinyFlowPage} />
        <Route path="/line/cohorts" component={LinyCohortsPage} />
        <Route path="/ltv/optouts" component={LtvOptoutsPage} />
        <Route path="/efo" component={EfoPage} />
        <Route path="/campaigns" component={CampaignsPage} />
        <Route path="/settings" component={SettingsPage} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          {/* ログインしていない間は中身を描かない。データAPI自体もサーバー側で止めている */}
          <AuthGate>
            <Router />
          </AuthGate>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
