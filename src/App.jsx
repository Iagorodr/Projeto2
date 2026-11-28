// Camada "View" raiz: lê o estado do controller e decide qual tela mostrar.
// Não guarda estado do negócio — só consome useAppController().
import { useEffect, useRef, useState } from "react";
import { lazyPage, prefetchPages } from "./views/shared/lazyPage.jsx";
import { MoreHorizontal, LogOut, Repeat, Download, CircleHelp } from "lucide-react";
import { useInstallPrompt } from "./hooks/useInstallPrompt.js";
import { useAppController } from "./controllers/useAppController.js";
import { styles } from "./styles/styles.js";
import { AppSidebar, GroupedSidebar, MobileBottomBar, MoreSheet } from "./views/shared/ui/index.js";
import { GlobalSearchProvider } from "./views/shared/GlobalSearch.jsx";
import { useIsMobile } from "./hooks/useIsMobile.js";
import { useBreakpoint } from "./hooks/useBreakpoint.js";
import { MENU_ITEMS, MENU_GROUPS, SUPERVISOR_MENU_ITEMS, TODAY, LANG_NAMES } from "./models/data.js";
import { CloseDeadlineBanner, CloseLockPanel } from "./views/shared/CloseDeadlineBanner.jsx";
import { formatPeriodLabel, closeDeadlineInfo, isoDateStr } from "./models/utils.js";
import { isSupervisorRole, getOpenPeriod, weekBlocksOfPayPeriod, staffWithGapsCount, unseenAvisosCount, countReviews, inReviewWindow } from "./models/utils.js";
import { T } from "./models/i18n.js";

import { isSupabaseConfigured } from "./models/supabaseClient.js";
import LoginScreen from "./views/LoginScreen.jsx";
import CompanyGateScreen from "./views/CompanyGateScreen.jsx";
import CompanyBlockedScreen from "./views/CompanyBlockedScreen.jsx";
import CompanyNotice from "./views/shared/CompanyNotice.jsx";
import SetNewPasswordScreen from "./views/SetNewPasswordScreen.jsx";
import { HelpFab, HELP_LABEL } from "./views/shared/HelpFab.jsx";
import { applyTheme, DEFAULT_THEME } from "./styles/theme.js";

// EmployeeMenuScreen.jsx (a lista de botões sem casca nenhuma) ficou
// substituído pelo EmployeeInicioScreen novo + a casca da Etapa 3 abaixo
// — ficheiro removido do projeto na limpeza pós-Etapa 4 (estava órfão,
// sem nenhum import).
// SupervisorDashboardScreen.jsx (o antigo "Início" do supervisor em
// PC/tablet, só notas/lembretes) ficou substituído pelo EmployeeInicioScreen
// novo (Etapa 4b, secção 5.1) — ficheiro removido do projeto na limpeza
// pós-Etapa 4 (estava órfão, sem nenhum import).

// Code splitting: cada página é carregada só quando é aberta (o telemóvel do
// funcionário não descarrega as páginas da gerência, e vice-versa). Depois do
// primeiro ecrã, as restantes páginas do perfil são pré-carregadas em segundo
// plano, para a navegação continuar instantânea.
const DashboardScreen = lazyPage(() => import("./views/management/DashboardScreen.jsx"));
const ClientesScreen = lazyPage(() => import("./views/management/ClientesScreen.jsx"));
const ContratantesScreen = lazyPage(() => import("./views/management/ContratantesScreen.jsx"));
const AgendasScreen = lazyPage(() => import("./views/management/AgendasScreen.jsx"));
const HorasScreen = lazyPage(() => import("./views/management/HorasScreen.jsx"));
const MonitoramentoScreen = lazyPage(() => import("./views/management/MonitoramentoScreen.jsx"));
const AvisosScreen = lazyPage(() => import("./views/management/AvisosScreen.jsx"));
const FuncionariosScreen = lazyPage(() => import("./views/management/FuncionariosScreen.jsx"));
const AcessosScreen = lazyPage(() => import("./views/management/AcessosScreen.jsx"));
const HistoricoScreen = lazyPage(() => import("./views/management/HistoricoScreen.jsx"));
const DefinicoesScreen = lazyPage(() => import("./views/management/DefinicoesScreen.jsx"));
const HelpScreen = lazyPage(() => import("./views/shared/HelpScreen.jsx"));
const HelpDrawer = lazyPage(() => import("./views/shared/HelpScreen.jsx").then((m) => ({ default: m.HelpDrawer })), { fallback: null });
const NotasScreen = lazyPage(() => import("./views/shared/NotasScreen.jsx"));
const Tutorial = lazyPage(() => import("./views/tutorial/Tutorial.jsx"), { fallback: null });
const EmployeeHorasScreen = lazyPage(() => import("./views/employee/EmployeeHorasScreen.jsx"));
const EmployeeAvisosScreen = lazyPage(() => import("./views/employee/EmployeeAvisosScreen.jsx"));
const EmployeeAgendaScreen = lazyPage(() => import("./views/employee/EmployeeAgendaScreen.jsx"));
const EmployeeClientesScreen = lazyPage(() => import("./views/employee/EmployeeClientesScreen.jsx"));
const EmployeeHistoricoScreen = lazyPage(() => import("./views/employee/EmployeeHistoricoScreen.jsx"));
const EmployeeInicioScreen = lazyPage(() => import("./views/employee/EmployeeInicioScreen.jsx"));

export default function App() {
  const c = useAppController();
  // Cor da empresa (redesign B1): aplica-se assim que as definições da empresa chegam.
  // Funcionários e supervisores (e a gerência em "Ver como funcionário") veem a
  // cor escolhida para o seu papel em Definições; sem escolha, a da empresa.
  const companyTheme = c.company && c.company.theme;
  const roleTheme = c.perspective === "employee" && c.me
    ? (isSupervisorRole(c.me.role) ? c.company?.supervisorTheme : c.company?.employeeTheme)
    : null;
  const activeTheme = roleTheme || companyTheme;
  const roleThemeShownRef = useRef(false);
  useEffect(() => {
    if (activeTheme) applyTheme(activeTheme);
    // Saiu de "Ver como funcionário" numa empresa sem cor guardada: volta à cor padrão.
    else if (roleThemeShownRef.current) applyTheme(DEFAULT_THEME);
    roleThemeShownRef.current = !!roleTheme;
  }, [activeTheme, roleTheme]);
  // Depois de entrar, pré-carrega em segundo plano as páginas deste perfil.
  useEffect(() => {
    if (c.perspective === "management") prefetchPages([DashboardScreen, HorasScreen, MonitoramentoScreen, AgendasScreen, AvisosScreen, NotasScreen, ClientesScreen, FuncionariosScreen, ContratantesScreen, HistoricoScreen, AcessosScreen, DefinicoesScreen]);
    else if (c.perspective === "employee") prefetchPages([EmployeeInicioScreen, EmployeeHorasScreen, EmployeeAgendaScreen, EmployeeAvisosScreen, EmployeeClientesScreen, EmployeeHistoricoScreen, NotasScreen]);
  }, [c.perspective]);
  const install = useInstallPrompt();
  const isMobile = useIsMobile();
  // Casca nova da Etapa 3 (sidebar/rail/barra inferior); a gerência
  // também usa `empTier` pro `AppSidebar` desde o Lote 4, 4.3 — o
  // CONTEÚDO de cada tela de gerência continua em `useIsMobile` (isso não
  // mudou, só a sidebar em volta).
  const empTier = useBreakpoint();
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  // Ajuda: no PC/tablet o botão "?" abre uma gaveta virada para a página atual; no telemóvel é uma
  // página ("ajuda") — por isso guardamos a última página real, para o pedido dizer de onde veio.
  const [helpOpen, setHelpOpen] = useState(false);
  // Tutorial de boas-vindas: aparece sozinho no primeiro acesso (c.tutorialPending) e pode ser revisto no Ajuda.
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const openTutorial = () => { setHelpOpen(false); setTutorialOpen(true); };
  const lastPageRef = useRef({ m: "dashboard", e: "menu" });
  useEffect(() => {
    if (c.screen !== "ajuda") lastPageRef.current.m = c.screen;
    if (c.empScreen !== "ajuda") lastPageRef.current.e = c.empScreen;
    setHelpOpen(false);
  }, [c.screen, c.empScreen]);
  // Ao trocar de ecrã volta ao topo (antes ficava na posição de rolagem do ecrã anterior).
  useEffect(() => { if (typeof window !== "undefined") window.scrollTo(0, 0); }, [c.screen, c.empScreen]);
  // styles.page tem minHeight fixo de 700px, pensado para desktop. Em telemóveis
  // (ex.: iPhone SE tem só 667px de altura) isso força o corpo a ficar mais alto
  // que o próprio ecrã, criando um pequeno scroll vertical sempre presente.
  const basePageStyle = isMobile ? { ...styles.page, minHeight: "100dvh", padding: "14px" } : styles.page;
  // QA (achado do Iago, print do login): o fundo em gradiente do login
  // ficava "dentro de uma caixa" por causa do padding da página (14px no
  // telemóvel, 20px nos outros tamanhos). Na tela de login a página não
  // tem padding nem centragem: o LoginScreen ocupa a tela toda, em
  // qualquer tamanho.
  const pageStyle = c.perspective === "login"
    ? { ...basePageStyle, padding: 0, minHeight: "100dvh", justifyContent: "flex-start", alignItems: "stretch" }
    : (!isMobile ? { ...basePageStyle, padding: 0, justifyContent: "flex-start", minHeight: "100dvh" } : basePageStyle);

  if (c.passwordGate) {
    return <SetNewPasswordScreen lang={c.lang} mode={c.passwordGate} onSave={c.setNewPassword} onLogout={c.logout} />;
  }

  return (
    <div style={pageStyle}>
      {c.loadError && (
        // QA pós-auditoria (Lote 1, item 2 — "Gravar só depois de ler"):
        // avisa quando a última leitura do Supabase falhou (`loadError`,
        // ver useAppController.js) — sem isto, um erro de leitura passava
        // em silêncio e os dados de demonstração em memória podiam acabar
        // gravados por cima dos reais.
        <div
          role="alert"
          style={{
            background: "#fff3cd", color: "#664d03", border: "1px solid #ffe69c",
            borderRadius: 8, padding: "10px 14px", marginBottom: 12,
            fontSize: 14, fontWeight: 500,
          }}
        >
          {T[c.lang].common.loadErrorBanner}
        </div>
      )}
      {c.perspective === "login" && c.companyBlock && (
        // Assinatura vencida (depois da tolerância) ou empresa suspensa.
        <CompanyBlockedScreen lang={c.lang} setLang={c.setLang} block={c.companyBlock} onBack={c.dismissCompanyBlock} />
      )}
      {c.perspective === "login" && !c.companyBlock && isSupabaseConfigured && !c.companyCode && !c.legacyDb && (
        // Várias empresas: antes do login, o código da empresa (uma vez por aparelho).
        // Enquanto se descobre se o banco já tem várias empresas, só o fundo (sem piscar o ecrã errado).
        c.companyGateReady
          ? <CompanyGateScreen lang={c.lang} setLang={c.setLang} onSubmit={c.submitCompanyCode} />
          : <div style={{ minHeight: "100dvh", flex: 1, background: "linear-gradient(160deg, var(--p1-12) 0%, var(--p1-35) 45%, var(--p1) 100%)" }} />
      )}
      {c.perspective === "login" && !c.companyBlock && (!isSupabaseConfigured || c.companyCode || c.legacyDb) && (
        <LoginScreen
          lang={c.lang} setLang={c.setLang}
          onEnterManagement={c.enterManagement} onEnterEmployee={c.enterEmployee}
          onLoginWithPassword={c.loginWithPassword} onRequestPasswordReset={c.requestPasswordReset} authLoading={c.authLoading} authError={c.authError}
          company={c.company} staff={c.staff} companyCode={c.legacyDb ? null : c.companyCode} onChangeCompany={c.changeCompany}
        />
      )}

      {c.perspective === "management" && (() => {
        // Lote 4, 4.3 (achado da Marta — "Menu verde da gerência"): troca
        // do `Sidebar` antigo (views/shared/Layout.jsx — fundo sólido, sem
        // o verde gradiente nem o "Sair" de verdade) pelo `AppSidebar` já
        // usado do lado funcionário/supervisor desde a Etapa 4, igual ao
        // documento pede: 236px sempre aberto no desktop (inclusive em
        // Agendas agora — a própria grade de 170px já rola na horizontal
        // dentro do cartão, ver AgendasScreen.jsx linha 587, então não
        // precisa mais forçar o menu a ícones só nessa tela), só ícones
        // (76px) no tablet, e o mesmo modo de ícones no celular ("o mínimo
        // que funcione", como o Iago aprovou — sem rail próprio pra
        // gerência, que é trabalho de Etapa 4 fora de escopo).
        const tSidebar = T[c.lang].sidebar;
        let overtimePending = 0;
        Object.values(c.horasData).forEach((data) => {
          data.entries.forEach((e) => { if (e.extra && !e.approved && !e.voided) overtimePending += 1; });
        });
        // Selo de Avisos = só o que a gerência ainda não viu (ver
        // `unseenAvisosCount`, utils.js) — desaparece ao abrir a tela de
        // Avisos, em vez de contar sempre os pedidos por resolver.
        const avisosOpenPeriod = getOpenPeriod(c.closedPeriods, c.cutoffDay, TODAY);
        const openPeriodNow = avisosOpenPeriod;
        const closeInfo = closeDeadlineInfo(openPeriodNow, TODAY, c.closeDeadlineDays);
        const pendingRequests = unseenAvisosCount(c.missingItems, c.sentItems, avisosOpenPeriod);
        // Visitas por conferir somam ao selo de Horas, mas só na última semana do período.
        const hoursReviews = countReviews(c.horasData, c.clients, openPeriodNow, { staff: c.staff, assignments: c.assignments, covers: c.covers, absences: c.absences }, isoDateStr(TODAY));
        const managementItems = MENU_ITEMS.map((item) => ({
          key: item.key, icon: item.icon, label: tSidebar[item.key],
          badge: item.key === "horas" ? ((overtimePending + (inReviewWindow(openPeriodNow, TODAY) ? hoursReviews.attention : 0)) || undefined)
            : item.key === "avisos" ? (pendingRequests || undefined)
            : undefined,
        }));
        managementItems.push({ key: "ajuda", icon: CircleHelp, label: tSidebar.ajuda });
        const itemByKey = Object.fromEntries(managementItems.map((it) => [it.key, it]));
        const menuGroups = MENU_GROUPS.map((g) => ({ key: g.key, label: tSidebar[g.key], items: g.items.map((k) => itemByKey[k]).filter(Boolean) }));
        const searchLabels = tSidebar;
        const pickSearch = (r) => {
          if (r.kind === "client") c.goTo("clientes", { clientId: r.id });
          else if (r.kind === "staff") c.goTo("funcionarios", { staffId: r.id });
          else c.goTo("contratantes", { contractorId: r.id });
        };
        const withSearch = (node) => (
          <GlobalSearchProvider enabled clients={c.clients} staff={c.staff} contractors={c.contractors || []} labels={searchLabels} onPick={pickSearch}>
            {node}
          </GlobalSearchProvider>
        );
        const canSwitchToEmployee = c.staff.find((s) => s.id === c.loggedInStaffId)?.role === "gerencia_supervisor";
        const mgmtItemsFull = canSwitchToEmployee
          ? [...managementItems, { key: "__switch", icon: Repeat, label: T[c.lang].common.viewAsEmployee }]
          : managementItems;
        const managementCollapsed = empTier === "desktop" ? false : "icons";
        // Nome de quem entrou, não da empresa (achado da Marta) — `staff`
        // não tem campo de foto (igual já era do lado supervisor/
        // funcionário, ver o `user` passado ao AppSidebar logo abaixo
        // nesta mesma tela, perto de "empTier === 'tablet'"), só a
        // `company` tem; por isso só o login direto da conta-mãe (sem
        // `loggedInStaffId`, ver resolveSessionAndRoute) ganha foto aqui.
        const managementUser = c.me
          ? { name: c.me.name, subtitle: T[c.lang].acessos.roleGerencia }
          : { name: c.company.name, photoUrl: c.company.photoUrl, subtitle: T[c.lang].acessos.roleGerencia };

        // QA (achado do Iago — "Agendas"): a grade de 7 dias precisa de
        // mais largura do que o `shell` padrão (1200) dá depois da
        // sidebar — com isso, nem 4 dias cabiam sem rolar, escondendo
        // "hoje" (geralmente o dia mais à direita) e sobrando uma faixa
        // enorme de fundo vazio dos dois lados do `shell` em ecrãs
        // largos. Só esta tela ganha um `shell` mais largo (1680); as
        // outras continuam exatamente como estavam.
        const shellStyle = (c.screen === "agendas" || c.screen === "monitoramento") ? { ...styles.shell, maxWidth: 1680 } : styles.shell;
        // Telemóvel (<640): sem menu lateral — barra em baixo (Dashboard · Horas ·
        // Agendas · Avisos · Mais) e o resto na folha "Mais" (com a língua e o Sair),
        // igual ao app do funcionário. PC e tablet ficam exatamente como estavam.
        const mgmtMobile = empTier === "mobile";
        const padX = mgmtMobile ? 14 : 24;
        const mgmtContent = (
          <div key={`${c.screen}:${c.navIntent ? JSON.stringify(c.navIntent) : ""}`} className="sx-page" style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, paddingBottom: mgmtMobile ? undefined : 72 /* espaço para o botão "?" não tapar a última linha */ }}>
            {c.companyNotice && (
              <div style={{ padding: `16px ${padX}px 0` }}>
                <CompanyNotice lang={c.lang} notice={c.companyNotice} audience="management" companyName={c.company.name} companyCode={c.companyCode} />
              </div>
            )}
            {c.screen === "dashboard" && closeInfo.overdue && (
              <CloseLockPanel lang={c.lang} periodLabel={formatPeriodLabel(openPeriodNow, c.lang)} onGoHours={() => c.setScreen("horas")} />
            )}
            {(c.screen === "dashboard" && !closeInfo.overdue || c.screen === "horas") && closeInfo.ended && (
              <div style={{ padding: `16px ${padX}px 0` }}><CloseDeadlineBanner lang={c.lang} info={closeInfo} role="management" onGoHours={c.screen === "horas" ? undefined : () => c.setScreen("horas")} /></div>
            )}
            {c.screen === "dashboard" && !closeInfo.overdue && (
              <DashboardScreen lang={c.lang} setLang={c.setLang} company={c.company} setCompany={c.setCompany} setSentItems={c.setSentItems} userName={c.me?.name || ""} clients={c.clients} staff={c.staff} horasData={c.horasData} missingItems={c.missingItems} sentItems={c.sentItems} contractAlertDays={c.contractAlertDays} highlightsMonths={c.highlightsMonths} highlightsRealtime={c.highlightsRealtime} reclamacaoBaseClients={c.reclamacaoBaseClients} reclamacaoExcelenteCount={c.reclamacaoExcelenteCount} reclamacaoRazoavelCount={c.reclamacaoRazoavelCount} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} personalNotes={c.personalNotes} absences={c.absences} assignments={c.assignments} covers={c.covers} contractors={c.contractors} closings={c.contractorClosings} onNavigate={c.goTo} />
            )}
            {c.screen === "clientes" && <ClientesScreen lang={c.lang} setLang={c.setLang} contractors={c.contractors} clients={c.clients} setClients={c.setClients} onDeleteClient={c.deleteClient} staff={c.staff} assignments={c.assignments} horasData={c.horasData} setHorasData={c.setHorasData} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} contractAlertDays={c.contractAlertDays} onNavigate={c.setScreen} sentItems={c.sentItems} navIntent={c.navIntent} covers={c.covers} setCovers={c.setCovers} absences={c.absences} />}
            {c.screen === "agendas" && <AgendasScreen contractors={c.contractors || []} lang={c.lang} setLang={c.setLang} absences={c.absences} setAbsences={c.setAbsences} covers={c.covers} setCovers={c.setCovers} clients={c.clients} setClients={c.setClients} staff={c.staff} assignments={c.assignments} setAssignments={c.setAssignments} onOpenClient={(id) => c.goTo("clientes", { clientId: id })} navIntent={c.navIntent} />}
            {c.screen === "horas" && <HorasScreen lang={c.lang} setLang={c.setLang} company={c.company} clients={c.clients} staff={c.staff} horasData={c.horasData} setHorasData={c.setHorasData} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} setClosedPeriods={c.setClosedPeriods} sentItems={c.sentItems} missingItems={c.missingItems} setSentItems={c.setSentItems} setMissingItems={c.setMissingItems} assignments={c.assignments} covers={c.covers} absences={c.absences} navIntent={c.navIntent} />}
            {c.screen === "monitoramento" && <MonitoramentoScreen lang={c.lang} setLang={c.setLang} staff={c.staff} clients={c.clients} horasData={c.horasData} assignments={c.assignments} covers={c.covers} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} absences={c.absences} sentItems={c.sentItems} setSentItems={c.setSentItems} company={c.company} setHorasData={c.setHorasData} setMissingItems={c.setMissingItems} />}
            {c.screen === "historico" && (
              <HistoricoScreen lang={c.lang} setLang={c.setLang} company={c.company} clients={c.clients} closedPeriods={c.closedPeriods} onDeletePeriods={(ids) => c.setClosedPeriods((prev) => prev.filter((p) => !ids.includes(p.id)))} reclamacaoBaseClients={c.reclamacaoBaseClients} reclamacaoExcelenteCount={c.reclamacaoExcelenteCount} reclamacaoRazoavelCount={c.reclamacaoRazoavelCount} />
            )}
            {c.screen === "avisos" && (
              <AvisosScreen lang={c.lang} setLang={c.setLang} staff={c.staff} clients={c.clients} missingItems={c.missingItems} setMissingItems={c.setMissingItems} sentItems={c.sentItems} setSentItems={c.setSentItems} setHorasData={c.setHorasData} closedPeriods={c.closedPeriods} cutoffDay={c.cutoffDay} />
            )}
            {c.screen === "notas" && (
              <NotasScreen lang={c.lang} setLang={c.setLang} ownerId="management" personalNotes={c.personalNotes} setPersonalNotes={c.setPersonalNotes} desktop absences={c.absences} setAbsences={c.setAbsences} setHorasData={c.setHorasData} staff={c.staff} clients={c.clients} />
            )}
            {c.screen === "funcionarios" && <FuncionariosScreen navIntent={c.navIntent} lang={c.lang} setLang={c.setLang} staff={c.staff} setStaff={c.setStaff} clients={c.clients} assignments={c.assignments} contractors={c.contractors} horasData={c.horasData} onDeleteStaff={c.deleteStaff} onNavigate={c.setScreen} openPeriodStart={isoDateStr(openPeriodNow.start)} companyEmail={c.company.email} />}
            {c.screen === "contratantes" && <ContratantesScreen lang={c.lang} setLang={c.setLang} contractors={c.contractors} setContractors={c.setContractors} onDeleteContractor={c.deleteContractor} clients={c.clients} setClients={c.setClients} staff={c.staff} horasData={c.horasData} closedPeriods={c.closedPeriods} cutoffDay={c.cutoffDay} assignments={c.assignments} covers={c.covers} absences={c.absences} closings={c.contractorClosings} onSaveClosing={c.saveClosing} companyName={c.company.name} companyInfo={c.company} who={c.company.email} onNavigate={c.goTo} navIntent={c.navIntent} />}
            {c.screen === "acessos" && <AcessosScreen lang={c.lang} setLang={c.setLang} staff={c.staff} setStaff={c.setStaff} companyEmail={c.company.email} />}
            {c.screen === "ajuda" && (
              <HelpScreen lang={c.lang} setLang={c.setLang} role="manager" reportKey={lastPageRef.current.m} userName={c.me?.name || c.company.name} onHome={() => c.setScreen(lastPageRef.current.m)} desktop={!mgmtMobile} onTutorial={openTutorial} />
            )}
            {c.screen === "definicoes" && (
              <DefinicoesScreen lang={c.lang} setLang={c.setLang} company={c.company} setCompany={c.setCompany} cutoffDay={c.cutoffDay} setCutoffDay={c.setCutoffDay} contractAlertDays={c.contractAlertDays} setContractAlertDays={c.setContractAlertDays} closeDeadlineDays={c.closeDeadlineDays} setCloseDeadlineDays={c.setCloseDeadlineDays} highlightsMonths={c.highlightsMonths} setHighlightsMonths={c.setHighlightsMonths} highlightsRealtime={c.highlightsRealtime} setHighlightsRealtime={c.setHighlightsRealtime} reclamacaoBaseClients={c.reclamacaoBaseClients} setReclamacaoBaseClients={c.setReclamacaoBaseClients} reclamacaoExcelenteCount={c.reclamacaoExcelenteCount} setReclamacaoExcelenteCount={c.setReclamacaoExcelenteCount} reclamacaoRazoavelCount={c.reclamacaoRazoavelCount} setReclamacaoRazoavelCount={c.setReclamacaoRazoavelCount} clients={c.clients} onFormatData={c.formatAllData} onVerifyPassword={c.verifyPassword} />
            )}
          </div>
        );
        if (mgmtMobile) {
          const byKey = Object.fromEntries(managementItems.map((it) => [it.key, it]));
          const bottomKeys = ["dashboard", "horas", "agendas", "avisos"];
          const bottomItems = [
            ...bottomKeys.map((k) => byKey[k]).filter(Boolean),
            { key: "__more", icon: MoreHorizontal, label: T[c.lang].common.more },
          ];
          const moreGroups = menuGroups
            .map((g) => ({ key: g.key, label: g.label, items: g.items.filter((it) => !bottomKeys.includes(it.key)).map((it) => ({ ...it, onSelect: () => c.setScreen(it.key) })) }))
            .filter((g) => g.items.length > 0);
          const moreItems = [
            ...moreGroups.flatMap((g) => g.items.map((it, i) => ({ ...it, groupLabel: i === 0 ? g.label : undefined }))),
            ...(canSwitchToEmployee ? [{ key: "__switch", icon: Repeat, label: T[c.lang].common.viewAsEmployee, onSelect: () => c.enterEmployee(c.loggedInStaffId) }] : []),
            ...(!install.installed ? [{
              key: "install", icon: Download, label: T[c.lang].common.installApp,
              onSelect: () => { if (install.canPromptNative) install.promptInstall(); else window.location.assign(`/instalar?lang=${c.lang}`); },
            }] : []),
            { key: "logout", icon: LogOut, label: T[c.lang].common.logout, logout: true, onSelect: () => c.logout() },
          ];
          const moreActive = !bottomKeys.includes(c.screen);
          return withSearch(
            <div style={{ minHeight: "calc(100dvh - 14px)", display: "flex", flexDirection: "column", width: "100%" }}>
              <div style={{ flex: 1, margin: "-14px -14px 0", minWidth: 0, display: "flex", flexDirection: "column" }}>
                {mgmtContent}
              </div>
              <MobileBottomBar
                activeKey={moreActive ? "__more" : c.screen}
                onNavigate={(key) => (key === "__more" ? setMoreSheetOpen(true) : c.setScreen(key))}
                items={bottomItems}
              />
              <MoreSheet
                open={moreSheetOpen} onClose={() => setMoreSheetOpen(false)} items={moreItems} variant="grid"
                activeKey={c.screen} user={{ name: managementUser.name, photoUrl: managementUser.photoUrl }}
                lang={c.lang} setLang={c.setLang} langNames={LANG_NAMES}
                searchLabel={tSidebar.search}
              />
            </div>
          );
        }
        return withSearch(
        <div style={shellStyle}>
          <GroupedSidebar
            groups={menuGroups} activeKey={c.screen}
            onNavigate={(k) => (k === "__switch" ? c.enterEmployee(c.loggedInStaffId) : c.setScreen(k))}
            extraItems={canSwitchToEmployee ? [{ key: "__switch", icon: Repeat, label: T[c.lang].common.viewAsEmployee }] : []}
            defaultCollapsed={managementCollapsed === "icons"} labels={tSidebar}
            user={managementUser} onLogout={c.logout} logoutLabel={T[c.lang].common.logout}
          />
          {mgmtContent}
          {c.screen !== "ajuda" && <HelpFab lang={c.lang} onClick={() => setHelpOpen(true)} />}
          {helpOpen && <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} lang={c.lang} role="manager" screenKey={c.screen} userName={c.me?.name || c.company.name} onTutorial={openTutorial} />}
        </div>
        );
      })()}

      {c.perspective === "employee" && c.me && (() => {
        // Casca nova da Etapa 3 pro funcionário/supervisor (documento,
        // 3.1-3.3): PC sidebar completa, tablet vira "rail" (108px,
        // variante que não existia pra este lado antes), telemóvel vira
        // barra inferior + folha "Mais". "Regra de ouro" (documento, 5):
        // os dois papéis usam os MESMOS ecrãs — a única diferença é
        // Monitoramento (só supervisor) e o selo de papel.
        const isSupervisor = isSupervisorRole(c.me.role);
        const tSidebar = T[c.lang].supervisorSidebar;
        // SUPERVISOR_MENU_ITEMS já tem a ordem certa do documento
        // (Início, Horas, Avisos, Agenda, Clientes, Histórico,
        // Monitoramento, Notas) com o ícone certo por chave — só falta
        // traduzir o rótulo e tirar Monitoramento pra quem não é
        // supervisor. O funcionário ganha aqui o acesso a "Notas" que só
        // tinha por rota direta até agora (o botão no menu antigo não
        // oferecia isso, mas a rota em si já funcionava).
        const roleItems = SUPERVISOR_MENU_ITEMS.filter((it) => isSupervisor || it.key !== "monitoramento");
        const isGerSup = c.me.role === "gerencia_supervisor";
        const sidebarItems = [
          ...roleItems.map((it) => ({
            key: it.key, icon: it.icon, label: tSidebar[it.key],
            badge: it.key === "avisos" ? c.myUnreadBadge : undefined,
          })),
          // Ajuda também no menu do PC/tablet (no telemóvel já está em "Mais").
          { key: "ajuda", icon: CircleHelp, label: HELP_LABEL[c.lang] || HELP_LABEL.pt },
          ...(isGerSup ? [{ key: "__switch", icon: Repeat, label: T[c.lang].common.viewAsManagement }] : []),
        ];

        // Aviso de assinatura: fica FORA de `body` (que no PC/tablet é uma linha
        // de colunas) — em cima de tudo, em qualquer tamanho de ecrã.
        const noticeEl = c.companyNotice
          ? <CompanyNotice lang={c.lang} notice={c.companyNotice} audience={isGerSup ? "management" : "employee"} companyName={c.company.name} companyCode={c.companyCode} />
          : null;
        const empCloseInfo = closeDeadlineInfo(getOpenPeriod(c.closedPeriods, c.cutoffDay, TODAY), TODAY, c.closeDeadlineDays);
        const body = (
          <>
            {c.empScreen === "menu" && empCloseInfo.ended && (
              <div style={{ padding: "12px 16px 0" }}><CloseDeadlineBanner lang={c.lang} info={empCloseInfo} role="employee" finalized={(c.horasData[c.me.id] || {}).status === "finalizado"} /></div>
            )}
            {c.empScreen === "menu" && (
              <EmployeeInicioScreen
                lang={c.lang} setLang={c.setLang} me={c.me} onNavigate={c.setEmpScreen}
                avisosBadge={c.myUnreadBadge} clients={c.clients} staff={c.staff} assignments={c.assignments}
                horasData={c.horasData} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} personalNotes={c.personalNotes} absences={c.absences} setAbsences={c.setAbsences} covers={c.covers}
                contractors={c.contractors} saveState={c.saveState} onRetrySave={c.retrySave}
              />
            )}
            {c.empScreen === "horas" && (
              <EmployeeHorasScreen topNotice={empCloseInfo.ended ? <CloseDeadlineBanner lang={c.lang} info={empCloseInfo} role="employee" finalized={(c.horasData[c.me.id] || {}).status === "finalizado"} /> : null} lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} staffId={c.me.id} company={c.company} clients={c.clients} staff={c.staff} assignments={c.assignments} horasData={c.horasData} setHorasData={c.setHorasData} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} setMissingItems={c.setMissingItems} absences={c.absences} setAbsences={c.setAbsences} covers={c.covers} saveState={c.saveState} onRetrySave={c.retrySave} />
            )}
            {c.empScreen === "avisos" && (
              <EmployeeAvisosScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} staffId={c.me.id} clients={c.clients} staff={c.staff} assignments={c.assignments} missingItems={c.missingItems} setMissingItems={c.setMissingItems} sentItems={c.sentItems} setSentItems={c.setSentItems} absences={c.absences} setAbsences={c.setAbsences} isSupervisor={isSupervisor} desktop={empTier !== "mobile"} />
            )}
            {c.empScreen === "agenda" && (
              <EmployeeAgendaScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} staffId={c.me.id} staff={c.staff} clients={c.clients} assignments={c.assignments} covers={c.covers} absences={c.absences} contractors={c.contractors || []} onOpenClient={c.openEmpClient} desktop={empTier !== "mobile"} />
            )}
            {c.empScreen === "clientes" && (
              <EmployeeClientesScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} onBackToAgenda={() => c.setEmpScreen("agenda")} focus={c.empClientFocus} onClearFocus={() => c.setEmpClientFocus(null)} staffId={c.me.id} clients={c.clients} assignments={c.assignments} canViewAll={!!c.me.canViewAllClients} desktop={empTier !== "mobile"} />
            )}
            {c.empScreen === "historico" && (
              <EmployeeHistoricoScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} staffId={c.me.id} company={c.company} clients={c.clients} staff={c.staff} horasData={c.horasData} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} desktop={empTier !== "mobile"} />
            )}
            {c.empScreen === "monitoramento" && (
              <MonitoramentoScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} staff={c.staff} clients={c.clients} horasData={c.horasData} assignments={c.assignments} covers={c.covers} cutoffDay={c.cutoffDay} closedPeriods={c.closedPeriods} absences={c.absences} />
            )}
            {c.empScreen === "ajuda" && (
              <HelpScreen lang={c.lang} setLang={c.setLang} role={isSupervisor ? "supervisor" : "employee"} reportKey={lastPageRef.current.e} userName={c.me.name} onHome={() => c.setEmpScreen(lastPageRef.current.e)} desktop={empTier !== "mobile"} onTutorial={openTutorial} />
            )}
            {c.empScreen === "notas" && (
              <NotasScreen lang={c.lang} setLang={c.setLang} onHome={() => c.setEmpScreen("menu")} ownerId={c.me.id} personalNotes={c.personalNotes} setPersonalNotes={c.setPersonalNotes} desktop={empTier !== "mobile"} />
            )}
          </>
        );

        if (empTier === "mobile") {
          // Telemóvel (<640): barra inferior fixa (Início·Horas·Agenda·
          // Avisos·Mais) substitui por completo o antigo EmployeeMenuScreen
          // (lista de botões sem casca nenhuma) — em Horas ela já dá lugar
          // à BottomActionBar do próprio ecrã (5.2.6), como sempre foi.
          const iconByKey = Object.fromEntries(SUPERVISOR_MENU_ITEMS.map((it) => [it.key, it.icon]));
          const bottomItems = [
            { key: "menu", icon: iconByKey.menu, label: tSidebar.menu },
            { key: "horas", icon: iconByKey.horas, label: tSidebar.horas },
            { key: "agenda", icon: iconByKey.agenda, label: tSidebar.agenda },
            { key: "avisos", icon: iconByKey.avisos, label: tSidebar.avisos, badge: c.myUnreadBadge },
            { key: "mais", icon: MoreHorizontal, label: T[c.lang].common.more },
          ];
          const moreItems = [
            { key: "clientes", icon: iconByKey.clientes, label: tSidebar.clientes, onSelect: () => c.setEmpScreen("clientes") },
            { key: "historico", icon: iconByKey.historico, label: tSidebar.historico, onSelect: () => c.setEmpScreen("historico") },
            { key: "notas", icon: iconByKey.notas, label: tSidebar.notas, onSelect: () => c.setEmpScreen("notas") },
            ...(isSupervisor ? [{
              key: "monitoramento", icon: iconByKey.monitoramento, label: tSidebar.monitoramento,
              // Selo do nº de funcionários com dias em falta — só aqui na
              // folha "Mais" (comentário do próprio MoreSheet.jsx), não na
              // sidebar/rail principal, que o documento (3.1) só dá selo a
              // Avisos.
              // QA pós-auditoria (Lote 2): `staffWithGapsCount` passou a devolver
              // { staffCount, totalDays } — este selo continua a ser a
              // contagem de FUNCIONÁRIOS, não de dias.
              badge: staffWithGapsCount(
                c.staff, c.horasData, c.clients, c.assignments,
                getOpenPeriod(c.closedPeriods, c.cutoffDay, TODAY),
                weekBlocksOfPayPeriod(getOpenPeriod(c.closedPeriods, c.cutoffDay, TODAY), c.cutoffDay),
                c.cutoffDay, TODAY, c.absences, c.covers
              ).staffCount || undefined,
              onSelect: () => c.setEmpScreen("monitoramento"),
            }] : []),
            // Lote 4, 4.2 (achado da Marta): no celular o "Sair" não existia
            // em lugar nenhum — último item da folha, sempre (o nome de
            // quem entrou vai no cabeçalho da folha, via prop `user` do
            // MoreSheet, não aqui). `logout: true` tira a seta (não é
            // navegação) no MoreSheet.jsx.
            ...(isGerSup ? [{ key: "switch", icon: Repeat, label: T[c.lang].common.viewAsManagement, onSelect: () => { setMoreSheetOpen(false); c.enterManagement(); } }] : []),
            // Ainda no navegador (não instalado): atalho para baixar o app.
            // Com o diálogo nativo (Chrome/Android) instala logo; nos outros
            // casos abre a página /instalar com o passo a passo.
            { key: "ajuda", icon: CircleHelp, label: HELP_LABEL[c.lang] || HELP_LABEL.pt, onSelect: () => c.setEmpScreen("ajuda") },
            ...(!install.installed ? [{
              key: "install", icon: Download, label: T[c.lang].common.installApp,
              onSelect: () => { if (install.canPromptNative) install.promptInstall(); else window.location.assign(`/instalar?lang=${c.lang}`); },
            }] : []),
            { key: "logout", icon: LogOut, label: T[c.lang].common.logout, logout: true, onSelect: () => c.logout() },
          ];
          // QA (achado do Iago): "em horas o menu em baixo desapare, quero
          // que fique fixo e aparece nessa tela tambem, deve esta igual
          // para funcionario" — era `hideBottomBar = c.empScreen === "horas"`,
          // que tirava a `MobileBottomBar` de navegação inteira nessa tela
          // (decisão antiga do próprio componente, ver comentário em
          // MobileBottomBar.jsx: "substituída" pela `BottomActionBar" do
          // ecrã). O Iago pediu o contrário agora — as duas convivem: a
          // `BottomActionBar` do ecrã (total do dia + "Finalizar dia")
          // continua exatamente igual (ela mesma decide quando aparece,
          // ver EmployeeHorasScreen.jsx), e por baixo dela a barra de
          // navegação normal, igual a todo o resto do app. Sem `if`
          // nenhum: supervisor e funcionário já passam pelo mesmo ramo
          // (`empTier === "mobile"`) aqui, então os dois ganham o mesmo
          // comportamento automaticamente.
          // Sem padding aqui: a `pageStyle` do topo do App já dá os 14px de
          // margem em telemóvel (igual já dava a todos estes ecrãs antes
          // desta casca existir) — só acrescento espaço por baixo pra não
          // ficar tapado pela barra inferior fixa.
          return (
            <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
              <div style={{ flex: 1, paddingBottom: 8 }}>
                {noticeEl && <div style={{ marginBottom: 12 }}>{noticeEl}</div>}
                {body}
              </div>
              <MobileBottomBar
                activeKey={c.empScreen === "mais" ? "" : c.empScreen}
                onNavigate={(key) => (key === "mais" ? setMoreSheetOpen(true) : c.setEmpScreen(key))}
                items={bottomItems}
              />
              <MoreSheet
                open={moreSheetOpen} onClose={() => setMoreSheetOpen(false)} items={moreItems} variant="grid"
                activeKey={c.empScreen} user={{ name: c.me.name, photoUrl: c.me.photoUrl }}
                lang={c.lang} setLang={c.setLang} langNames={LANG_NAMES}
              />
            </div>
          );
        }

        // Tablet (640-1023, "rail" de 108px — variante nova, nunca usada
        // antes pra este lado) e PC (≥1024, sidebar completa de 236px).
        return (
          <div style={styles.shell}>
            <AppSidebar
              items={sidebarItems} activeKey={c.empScreen} onNavigate={(k) => (k === "__switch" ? c.enterManagement() : c.setEmpScreen(k))}
              density="supervisor" collapsed={empTier === "tablet" ? "rail" : false}
              user={{ name: c.me.name, subtitle: isSupervisor ? T[c.lang].acessos.roleSupervisor : undefined }}
              onLogout={c.logout} logoutLabel={T[c.lang].common.logout}
            />
            <div style={{ flex: 1, minWidth: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}>
              {noticeEl && <div style={{ padding: "16px 24px 0" }}>{noticeEl}</div>}
              <div style={{ flex: 1, display: "flex", justifyContent: "center", padding: "24px 24px 40px" }}>
                {body}
              </div>
            </div>
            {c.empScreen !== "ajuda" && <HelpFab lang={c.lang} onClick={() => setHelpOpen(true)} />}
            {helpOpen && <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} lang={c.lang} role={isSupervisor ? "supervisor" : "employee"} screenKey={c.empScreen} userName={c.me.name} onTutorial={openTutorial} />}
          </div>
        );
      })()}

      {(c.tutorialPending || tutorialOpen) && (c.perspective === "management" || (c.perspective === "employee" && c.me)) && (
        <Tutorial
          lang={c.lang}
          role={c.perspective === "management" ? "manager" : isSupervisorRole(c.me.role) ? "supervisor" : "employee"}
          userName={c.me?.name || ""}
          companyName={c.company?.name || ""}
          onClose={() => { setTutorialOpen(false); if (c.tutorialPending) c.finishTutorial(); }}
        />
      )}
    </div>
  );
}
