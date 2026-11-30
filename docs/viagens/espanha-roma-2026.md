# Espanha e Roma — Natal 2026 (11 a 31/12/2026)

Viagem cadastrada a partir do roteiro aprovado pela família
(`ROTEIRO_ESPANHA_E_ROMA_2026.pdf`). A fonte única de dados é
`src/services/viagens/espanhaRoma2026.ts`; o SQL em
`supabase/seeds/viagem_espanha_roma_2026-12.sql` é gerado a partir dele.

## Quem vai

| Pessoa | Origem no app | WhatsApp | Observação |
| --- | --- | --- | --- |
| Bárbara | Importada da viagem anterior | o já cadastrado | Organizadora: recebe alertas de clima e replanejamento |
| Gabriela (Gabi, 4 anos) | Importada da viagem anterior | — | Aparece nas mensagens, não recebe (menor) |
| Valentina Nogueira | Nova; convidada para o app | informado na aplicação do seed (não fica no repositório) | Data de nascimento provisória — corrigir no app |
| Ykila | Importada **se** já existir no tenant | — | Citada no roteiro de Roma; cadastrar se não existir |

Convite do app: papel *participante*, no e-mail informado pela família. O
e-mail e o WhatsApp da Valentina não ficam no repositório (dado pessoal): o
seed os recebe na sessão (`nogaria.valentina_email` / `nogaria.valentina_phone`,
ver cabeçalho do SQL) ou eles são preenchidos pelo app (Conta → Equipe;
Participantes). Ao criar a conta com o e-mail convidado em
https://nogaria-travel.vercel.app, a Valentina entra direto no tenant.

## O roteiro em uma tabela

| Período | Base | Destaques |
| --- | --- | --- |
| 11/12 | Madri | Chegada, churros na San Ginés, jantar cedo |
| 12/12 | → San Pedro del Pinatar | Toledo: Mirador del Valle, Catedral, Zocodover, Alcázar |
| 13–17/12 | San Pedro del Pinatar | Cartagena, salinas e flamingos, lama de Lo Pagán, Mar Menor; opções em Cabo de Palos, Murcia, Torrevieja e Alicante |
| 18–21/12 | Roma (Muzio, Prati) | Castel Sant'Angelo, Vaticano (9h30, reservado), Trevi–Panteão–Navona, Fórum + Palatino + Coliseu (13h45, reservado), São Pedro |
| 21/12 noite | → Hospital de Órbigo | Voo 18h05 Roma → Alicante; o pai da Valentina busca no aeroporto |
| 22–28/12 | Hospital de Órbigo | El Gordo, ponte do Passo Honroso, neve em Valgrande-Pajares (23, reserva 26), Natal, Salamanca (27) |
| 29/12 | → Madri | Segóvia: Aqueduto, cochinillo, Alcázar (14h30); luzes de Natal e Casino Gran Vía |
| 30/12 | Madri | Atlantis Aquarium (intu Xanadú), tarde de malas |
| 31/12 | — | Retorno ao Brasil |

Itens que o PDF marca como "se couber", "se o tempo ajudar" ou "conforme
abertura" estão como **opcionais**: aparecem no app, mas o bot não pergunta
"isso rolou?" sobre eles.

## O assessor no WhatsApp

### Persona e tom

- **Quem fala:** a assessora de viagem da Nogária — calorosa, curiosa, bem
  informada, nunca formal. Chama cada pessoa pelo nome (`{nome}`).
- **Estrutura de toda mensagem:** uma história curta do lugar → uma dica
  prática do dia → um convite a responder.
- **Por que o convite a responder importa:** a Meta só entrega texto livre
  dentro de 24h desde a última mensagem da pessoa. Cada resposta reabre essa
  janela para o digest e os avisos do dia seguinte.
- **Limites:** 1 mensagem do assessor por dia; nada entre 22h e 7h locais;
  emojis pontuais; nenhuma mensagem para a Gabi.

### O que cada pessoa recebe por dia, durante a viagem

| Hora (local) | Mensagem | Origem |
| --- | --- | --- |
| Manhã (horário do digest) | Roteiro do dia (lista) + clima da cidade do dia | `daily-digest` |
| 7h–18h | "Clima do dia": história, dica e convite | `trip-broadcasts` (novo) |
| Conforme o roteiro | "Daqui a N min" — só em 14 momentos de decisão na viagem toda | `activity-reminders` |
| Depois das atividades | "Isso rolou?" em lote, só sobre compromissos (não opcionais, nem deslocamentos) | `activity-checkins` |
| Noite (horário da prévia) | Prévia de amanhã | `daily-digest` |

### Calendário das mensagens programadas

| Data | Hora | Tema |
| --- | --- | --- |
| 01/12 | 19h30 (Brasília) | Boas-vindas, faltam 10 dias |
| 01/12 | 19h45 (Brasília) | Só para a Valentina: convite do app e as duas tarefas dela |
| 02/12 | 19h30 | Toledo, cidade das três culturas; marzipã |
| 03/12 | 19h30 | Mar Menor, flamingos e a lama |
| 04/12 | 19h30 | Roma: Coliseu e a moeda da Trevi |
| 05/12 | 19h30 | Vaticano e Capela Sistina; pendência da Gabi |
| 06/12 | 19h30 | Neve em Valgrande-Pajares e o El Gordo |
| 07/12 | 19h30 | Salamanca: a rã e o astronauta |
| 08/12 | 19h30 | Segóvia: Aqueduto, Alcázar, cochinillo |
| 09/12 | 19h30 | Checklist: documentos, tomadas, roupas, euros |
| 10/12 | 19h30 | Véspera: imigração com biometria (EES) e jet lag |
| 11/12 | 15h (Madri) | Bem-vindos; churros e jantar cedo |
| 12/12 | 9h20 | Toledo: ordem do dia, Transparente, estrada às 14h |
| 13/12 | 8h30 | Cartagena de 3 mil anos; café asiático |
| 14/12 | 10h | Dia flexível; arroz caldero em Cabo de Palos |
| 15/12 | 10h | Opções: Murcia ou Laguna Rosa |
| 16/12 | 10h | Castillo de Santa Bárbara, em Alicante |
| 17/12 | 18h | Véspera de Roma: check-in da Ryanair |
| 18/12 | 16h (Roma) | Benvenuti; pôr do sol no Castel Sant'Angelo |
| 19/12 | 8h | Dia do Vaticano: Corredor 2, voucher, Befana em Navona |
| 20/12 | 8h | Roma antiga: Fórum, Palatino, Coliseu às 13h45 |
| 21/12 | 7h | Último dia em Roma; viagem longa à noite |
| 22/12 | 12h30 (Madri) | Hospital de Órbigo, Passo Honroso, El Gordo |
| 23/12 | 8h | Checklist da neve |
| 24/12 | 17h | Feliz Nochebuena |
| 25/12 | 11h | Feliz Natal |
| 26/12 | 9h | Neve (reserva) ou Astorga e o chocolate |
| 27/12 | 8h15 | Salamanca: caça à rã e ao astronauta |
| 28/12 | 10h | Santos Inocentes; malas prontas |
| 29/12 | 7h30 | Segóvia e Madri: ordem do dia |
| 30/12 | 8h15 | Aquário e plano B de neve coberta |
| 31/12 | 8h | Despedida e as 12 uvas |

O texto completo de cada mensagem está em `MENSAGENS_ESPANHA_ROMA`. Para
mudar uma mensagem: editar o módulo, regerar o seed e reaplicar — o upsert
é por `slug`, então mensagens já entregues não são reenviadas.

## Pendências (já cadastradas como tarefas no app)

1. Autorização de viagem internacional da Gabi, se um dos pais não viajar
   (Resolução CNJ nº 131/2011).
2. Regras de entrada no Espaço Schengen: EES (biometria) e ETIAS.
3. Voo internacional de ida e volta e hospedagens de Madri e San Pedro del
   Pinatar — os horários de 11/12 e 31/12 são provisórios até isso entrar.
4. Vaticano: e-mail para tours.musei@scv.va sobre a Gabi e a Sistina.
5. Coliseu: documento da tarifa reduzida da Valentina; ISIC/libretto.
6. Alcázar de Segóvia (29/12, 14h30), Atlantis Aquarium (30/12), cochinillo.
7. Ryanair: check-in online, bagagem e carrinho; voo de 21/12 (localizador e
   aeroporto de Roma).

## Riscos conhecidos

- **Janela de 24h da Meta.** Mensagem programada é texto livre: quem não
  falou com o bot nas últimas 24h pode não receber. A Valentina nunca falou
  com o bot — peça para ela mandar um "oi" para o número do bot antes de
  01/12, 19h30. Uma mensagem que falha é tentada de novo por até 6h.
- **Fuso do bot.** O seed muda o fuso do tenant para `Europe/Madrid`. Depois
  da viagem, voltar para `America/Sao_Paulo` em Conta → Bot do WhatsApp.
- **Dados provisórios.** Data de nascimento da Valentina, voos sem
  localizador e o endereço da casa em Hospital de Órbigo.
