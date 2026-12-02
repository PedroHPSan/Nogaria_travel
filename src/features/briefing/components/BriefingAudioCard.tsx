import React from 'react';
import { Sparkles, Play, Pause, Square } from 'lucide-react';

interface BriefingAudioCardProps {
  selectedDate: string;
  participantNames: string;
  controls: {
    isPlaying: boolean;
    isPaused: boolean;
    onPlay: () => void;
    onPause: () => void;
    onStop: () => void;
  };
}

export const BriefingAudioCard: React.FC<BriefingAudioCardProps> = ({
  selectedDate,
  participantNames,
  controls,
}) => (
  <div className="hero-banner p-6 rounded-2xl border border-indigo-500/30 shadow-xl relative overflow-hidden">
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/10 border border-indigo-500/30 text-indigo-300 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5 text-accent-400" />
          Assistente de Voz IA • Leitura em Português (pt-BR)
        </div>
        <h3 className="text-lg font-bold text-ink-100">
          Relatório Falado do Dia: {new Date(`${selectedDate}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
        </h3>
        <p className="text-xs text-ink-300 max-w-xl">
          Clique no botão de reprodução para ouvir o áudio executivo preparado para o grupo ({participantNames}).
        </p>
      </div>

      <div className="flex items-center gap-3 self-start md:self-center">
        {!controls.isPlaying ? (
          <button
            type="button"
            onClick={controls.onPlay}
            className="px-5 py-3 rounded-2xl bg-gradient-to-r from-indigo-600 to-accent-600 hover:from-indigo-500 hover:to-accent-500 text-white font-bold text-xs shadow-lg shadow-accent-600/30 transition flex items-center gap-2"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Ouvir Briefing Falado</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={controls.onPause}
            className="px-5 py-3 rounded-2xl bg-warning-600 hover:bg-warning-500 text-white font-bold text-xs shadow-lg shadow-warning-600/30 transition flex items-center gap-2"
          >
            <Pause className="w-4 h-4 fill-white" />
            <span>Pausar</span>
          </button>
        )}

        {(controls.isPlaying || controls.isPaused) && (
          <button
            type="button"
            onClick={controls.onStop}
            className="p-3 rounded-2xl bg-ink-800 hover:bg-ink-700 text-danger-400 font-bold text-xs transition"
            title="Parar Áudio"
          >
            <Square className="w-4 h-4 fill-danger-400" />
          </button>
        )}
      </div>
    </div>

    {controls.isPlaying && (
      <div className="mt-4 pt-3 border-t border-indigo-500/20 flex items-center gap-1.5 justify-center">
        <div className="w-1.5 h-6 bg-indigo-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
        <div className="w-1.5 h-8 bg-accent-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
        <div className="w-1.5 h-4 bg-indigo-300 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
        <div className="w-1.5 h-7 bg-success-400 rounded-full animate-bounce" style={{ animationDelay: '450ms' }} />
        <div className="w-1.5 h-5 bg-accent-300 rounded-full animate-bounce" style={{ animationDelay: '600ms' }} />
        <span className="text-xs text-indigo-300 font-medium ml-2">Reproduzindo sintetizador de voz...</span>
      </div>
    )}
  </div>
);
