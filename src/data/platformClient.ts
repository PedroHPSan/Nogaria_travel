import { supabase } from '../services/supabaseClient';
import type { PlatformClient } from './platformQueries';
import type { UsageEventClient } from './useScreenViewTracking';

// O cliente tipado do supabase-js é genérico por tabela/função; a tela Plataforma só usa estes shapes.
export const platformClient = supabase as unknown as PlatformClient;
export const usageEventClient = supabase as unknown as UsageEventClient;
