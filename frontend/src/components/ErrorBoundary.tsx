import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import LogoMark from './LogoMark';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: undefined });
    window.location.hash = '';
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0D0E] text-[#F3F4F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#14181B] border border-[#2B3032] rounded-2xl p-8 text-center shadow-2xl">
            <div className="flex justify-center mb-4">
              <LogoMark />
            </div>
            <h1 className="font-['Barlow_Condensed',sans-serif] font-black text-3xl uppercase tracking-wider text-[#F3F4F6] mb-2">
              TUKI BIKES
            </h1>
            <p className="text-[var(--brand-text,#6DAF35)] text-sm font-semibold uppercase tracking-widest mb-4">
              La sesión se restableció
            </p>
            <p className="text-[#A6ADB0] text-sm mb-6 leading-relaxed">
              Ocurrió un error inesperado al procesar la pantalla. Hemos asegurado tus datos para que puedas continuar comprando sin interrupciones.
            </p>
            <button
              onClick={this.handleReset}
              className="w-full py-3.5 bg-[#6DAF35] hover:bg-[#7DC63D] text-[#0B0D0E] font-bold rounded-xl transition-colors tracking-wide cursor-pointer"
            >
              Volver a la tienda
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
