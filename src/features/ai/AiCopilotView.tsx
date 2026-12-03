import React, { useEffect, useRef, useState } from 'react';
import { Cpu } from 'lucide-react';
import { ViewHeader } from '../../components/ui/ViewHeader';
import { useAuth } from '../../context/AuthContext';
import { useTrip } from '../../context/TripContext';
import { sendCopilotMessage } from '../../services/ai/copilotClient';
import { AiCopilotChatPanel, type CopilotUiMessage } from './components/AiCopilotChatPanel';
import { AiProviderSettingsCard } from './components/AiProviderSettingsCard';
import { AiUsageLogsCard } from './components/AiUsageLogsCard';

export const AiCopilotView: React.FC = () => {
  const { activeRole } = useAuth();
  const { activeTrip, participants, aiProviders, addAiProvider, updateAiProvider, aiLogs } = useTrip();
  const canEditConfig = activeRole === 'admin';

  // Tenant novo: caso ainda não exista config padrão, somente admins podem criar.
  const createdDefaultRef = useRef(false);
  useEffect(() => {
    if (!canEditConfig || aiProviders.length > 0 || createdDefaultRef.current) return;
    createdDefaultRef.current = true;
    addAiProvider({
      provider: 'gemini',
      model_name: 'gemini-3.8-flash',
      is_active: true,
      is_default: true,
      daily_token_limit: 100000,
      monthly_budget_usd: 20,
      temperature: 0.3,
    });
  }, [canEditConfig, aiProviders.length, addAiProvider]);

  const [activeProviderId, setActiveProviderId] = useState<string>(
    aiProviders.find(p => p.is_default)?.id || aiProviders[0]?.id || 'ai-gemini',
  );

  useEffect(() => {
    if (activeProviderId === 'ai-gemini' && aiProviders.length > 0) {
      setActiveProviderId(aiProviders.find(p => p.is_default)?.id ?? aiProviders[0].id);
    }
  }, [aiProviders, activeProviderId]);

  const minors = participants.filter(p => p.is_minor);
  const minorsLabel =
    minors.length > 0
      ? minors.map(p => `${p.nickname || p.full_name} (${p.age} anos)`).join(' e ')
      : 'os participantes menores de idade';

  const [promptInput, setPromptInput] = useState('');
  const [messages, setMessages] = useState<CopilotUiMessage[]>([
    {
      role: 'assistant',
      content: `Olá! Sou o Copiloto de Inteligência Artificial da Plataforma de Viagens. Analisei a viagem "${activeTrip.title}" e estou pronto para responder perguntas sobre voos, hospedagens, gift cards, orçamento, bagagens ou restrições de idade para ${minorsLabel}.`,
      timestamp: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [isProcessing, setIsProcessing] = useState(false);

  const activeProvider = aiProviders.find(p => p.id === activeProviderId) || aiProviders[0];
  // Gemini 3.x remove temperature/top_p/top_k do generationConfig (ver
  // buildGenerationConfig em _shared/gemini.ts) — o slider continua salvando
  // o valor (o caminho Claude usa), só deixa de ter efeito no Gemini.
  const isGemini38OrLater =
    activeProvider?.provider === 'gemini' && (activeProvider?.model_name ?? '').startsWith('gemini-3.');

  const handleSend = async (textToSend?: string) => {
    const query = textToSend || promptInput;
    if (!query.trim() || isProcessing) return;

    const userTime = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const historyForCall = messages.map(m => ({ role: m.role, text: m.content }));
    setMessages(prev => [...prev, { role: 'user', content: query, timestamp: userTime }]);
    if (!textToSend) setPromptInput('');
    setIsProcessing(true);

    // ai_usage_logs já é gravado pela Edge Function — addAiLog() não é chamado
    // aqui de novo pra não duplicar o registro de custo.
    const result = await sendCopilotMessage({ trip_id: activeTrip.id, message: query, history: historyForCall });

    const botTime = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    setMessages(prev => [
      ...prev,
      { role: 'assistant', content: result.text ?? result.error ?? 'Não consegui responder agora.', timestamp: botTime },
    ]);
    setIsProcessing(false);
  };

  return (
    <div className="space-y-6 pb-20">
      <ViewHeader
        title="Copiloto IA & Configuração do Modelo"
        subtitle="Chat com acesso real ao roteiro, tarefas e voos da viagem, com busca na web quando faltar informação. Gemini e Claude são os provedores implementados; escolha abaixo."
        actions={
          <div className="flex items-center gap-2 p-1.5 rounded-xl bg-ink-900 border border-ink-800 text-xs">
            <Cpu className="w-4 h-4 text-accent-400" />
            <span className="font-semibold text-ink-300">Provedor Ativo:</span>
            <select
              value={activeProviderId}
              onChange={e => setActiveProviderId(e.target.value)}
              className="px-2.5 py-1 rounded-lg bg-ink-950 border border-ink-700 text-ink-100 font-bold text-xs"
            >
              {aiProviders.map(p => (
                <option key={p.id} value={p.id}>
                  {p.provider.toUpperCase()} ({p.model_name})
                </option>
              ))}
            </select>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <AiCopilotChatPanel
          activeProvider={activeProvider}
          messages={messages}
          promptInput={promptInput}
          isProcessing={isProcessing}
          onPromptChange={setPromptInput}
          onSend={handleSend}
        />

        <div className="space-y-4">
          <AiProviderSettingsCard
            activeProvider={activeProvider}
            isGemini38OrLater={isGemini38OrLater}
            canEditConfig={canEditConfig}
            onUpdateProvider={updateAiProvider}
          />
          <AiUsageLogsCard logs={aiLogs} />
        </div>
      </div>
    </div>
  );
};
