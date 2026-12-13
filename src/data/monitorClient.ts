import { supabase } from '../services/supabaseClient';
import type { MonitorClient } from './monitorQueries';

// O builder do supabase-js é genérico por tabela; o Monitor só usa a forma estrutural de MonitorClient.
export const monitorClient = supabase as unknown as MonitorClient;
