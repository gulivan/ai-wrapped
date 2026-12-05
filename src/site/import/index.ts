import { createElement } from "react";
import { createRoot } from "react-dom/client";
import "../site.css";
import ImportPage from "./ImportPage";
import "../../wrapped/i18n/locales";
import { browserLocale, setLocale } from "../../wrapped/i18n";

setLocale(browserLocale());

const container = document.getElementById("root");
if (container) createRoot(container).render(createElement(ImportPage));
