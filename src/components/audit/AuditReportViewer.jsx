import React from 'react';
import { Icone } from '../ui.jsx';
import { useI18n } from '../../i18n.jsx';

export default function AuditReportViewer({
  visivel,
  instrucaoExtraIa,
  setInstrucaoExtraIa,
  textoRelatorio,
  onCopiarTudo,
  onFechar,
}) {
  const { tr } = useI18n();
  if (!visivel) return null;

  return (
    <div className="bloco-cofre audit-report-viewer">
      <div className="audit-report-header">
        <div>
          <h4>{tr('Relatório Estruturado de Revisão', 'Structured Review Report')}</h4>
          <p className="dica-texto">
            {tr(
              'Inclui citações, parágrafos (§), linhas e diagnósticos para revisão manual ou assistida.',
              'Includes citations, paragraphs (§), lines and diagnostics for manual or assisted review.'
            )}
          </p>
        </div>
        <div className="audit-report-actions">
          <button type="button" className="btn pequeno primario" onClick={onCopiarTudo}>
            <Icone nome="copy" tam={13} /> {tr('Copiar Relatório', 'Copy Report')}
          </button>
          <button type="button" className="btn pequeno fantasma" onClick={onFechar}>
            {tr('Fechar ×', 'Close ×')}
          </button>
        </div>
      </div>

      <label className="campo audit-report-field">
        <span className="campo-rotulo">
          {tr(
            'Instrução no topo do relatório (editável):',
            'Instruction at the top of the report (editable):'
          )}
        </span>
        <input value={instrucaoExtraIa} onChange={(e) => setInstrucaoExtraIa(e.target.value)} />
      </label>

      <textarea rows={12} readOnly value={textoRelatorio} className="audit-prompt-textarea" />
    </div>
  );
}
