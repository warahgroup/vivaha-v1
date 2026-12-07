import { StrictMode, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { AuthProvider } from "./auth";
import { Layout } from "./layout";
import { Home } from "./pages/Home";
import { Start } from "./pages/Start";
import { ChatList, ChatScreen } from "./pages/Chats";
import { ServiceList, ServiceScreen } from "./pages/Services";
import { Plan } from "./pages/Plan";
import { LearnList, LearnArticle } from "./pages/Learn";
import { Notifications } from "./pages/Notifications";
import { Contacts } from "./pages/Contacts";
import { MyDetails } from "./pages/MyDetails";
import { Profile } from "./pages/Profile";
import { Expert } from "./pages/Expert";
import { More } from "./pages/More";
import { Privacy } from "./pages/Privacy";
import { Family } from "./pages/Family";
import { NotFound } from "./pages/NotFound";
import { Loading } from "./ui";
import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import "@fontsource-variable/manrope/index.css";
import "@fontsource/noto-sans-tamil/tamil-400.css";
import "@fontsource/noto-sans-tamil/tamil-600.css";
import "./styles.css";

// Admin code is loaded only when an admin opens it.
const Admin = lazy(() => import("./admin/Admin"));

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/family/:token" element={<Family />} />
          <Route
            path="/admin/*"
            element={
              <Suspense fallback={<Loading />}>
                <Admin />
              </Suspense>
            }
          />
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="start" element={<Start />} />
            <Route path="chats" element={<ChatList />} />
            <Route path="chats/:chatKey" element={<ChatScreen />} />
            <Route path="services" element={<ServiceList />} />
            <Route path="services/:slug" element={<ServiceScreen />} />
            <Route path="plan" element={<Plan />} />
            <Route path="learn" element={<LearnList />} />
            <Route path="learn/:slug" element={<LearnArticle />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="contacts" element={<Contacts />} />
            <Route path="my-details" element={<MyDetails />} />
            <Route path="profile" element={<Profile />} />
            <Route path="expert" element={<Expert />} />
            <Route path="more" element={<More />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  </StrictMode>,
);
