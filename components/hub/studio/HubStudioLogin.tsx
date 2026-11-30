import React from 'react';
import { Check } from 'lucide-react';
import HubAuthDialog from '../HubAuthDialog';
import type { HubAudience, HubCheckoutIntent } from '../types';
import './studio.css';
import HubBrandMark from './HubBrandMark';
import { HubBook } from './HubShelf';
import { hubShelfCovers } from './covers';
import { HUB_LOGIN_SAMPLE } from './loginSample';
import { hubStudioBrandStyle } from './brandTokens';

const PROOF = ['70 aulas prontas, do A1 ao C2', '17 ferramentas de IA', 'Correção em português', 'Aluno entra sem cadastro'];

const HubStudioLogin: React.FC<{
  checkoutIntent: HubCheckoutIntent | null;
  links: { teachers: string; schools: string; wolfie: string };
  onAuthenticated: (audience: HubAudience, accountName?: string) => Promise<void>;
}> = ({ checkoutIntent, links, onAuthenticated }) => {
  const books = hubShelfCovers(HUB_LOGIN_SAMPLE.map((b) => ({ ...b })));
  return (
    <div className="hub-studio hs-login" style={hubStudioBrandStyle('dark') as React.CSSProperties}>
      <section className="hs-login__hero">
        <HubBrandMark subtitle="Para professores de inglês" />
        <h1>Sua próxima aula, <em>pronta em minutos.</em></h1>
        <p style={{ marginTop: 16, fontSize: 18, maxWidth: '46ch', color: 'var(--hs-muted)' }}>Biblioteca licenciada, IA que cria no nível do seu aluno e seus alunos num lugar só. Feito para quem dá aula de inglês.</p>
        <ul style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 22, padding: 0, listStyle: 'none' }}>{PROOF.map((p) => <li key={p} className="hs-chip" style={{ padding: '8px 12px', fontSize: 13 }}><Check size={14} />{p}</li>)}</ul>
        <div className="hs-orbit" aria-hidden="true">
          <div className="hs-orbit__stage">
            <div className="hs-orbit__ring" />
            <div className="hs-orbit__spin">
              {books.map(({ item, cover }, i) => (
                <div key={item.id} style={{ position: 'absolute', inset: 0, transformStyle: 'preserve-3d', transform: `rotateY(${i * 72}deg) translateZ(210px)` }}>
                  <HubBook item={item} cover={cover} tabIndex={-1} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section className="hs-login__panel">
        <div className="hs-auth">
          <span className="hs-kicker">Área do professor</span>
          <HubAuthDialog inline initialMode="login" initialAudience="EDUCATOR" checkoutIntent={checkoutIntent} onClose={() => undefined} onAuthenticated={onAuthenticated} />
          <nav aria-label="Conheça as soluções" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: 'var(--hs-muted)', marginTop: 6 }}>
            <a href={links.teachers}>Planos para professores</a><a href={links.schools}>Para escolas</a><a href={links.wolfie}>Praticar inglês com o Wolfie</a>
          </nav>
        </div>
      </section>
    </div>
  );
};

export default HubStudioLogin;
