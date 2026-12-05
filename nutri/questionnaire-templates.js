// Starting points for a clinician to review and adapt before saving or assigning.
const written = (id, title, required = false) => ({id, title, type: 'text', required});
const scale = (id, title, direction = 'positive') => ({id, title, type: 'scale', required: true, direction});
const choice = (id, title, options) => ({id, title, type: 'choice', required: true, options});
const easeFaces = [
  {emoji:'😟', label:'Muito difícil', score:0},
  {emoji:'🙁', label:'Difícil', score:1},
  {emoji:'😐', label:'Mais ou menos', score:2},
  {emoji:'🙂', label:'Fácil', score:3},
  {emoji:'😄', label:'Muito fácil', score:4}
];
const week = [
  {...choice('nutri-week-ease','Como foi seguir o plano nesta semana?',easeFaces.map(x=>x.label)), visual:'faces', faces:easeFaces, direction:'positive'},
  scale('nutri-week-energy','De 0 a 10, como esteve sua disposição durante o dia?'),
  choice('nutri-week-meal','Em qual refeição você mais precisou adaptar o plano?',['Café da manhã','Almoço','Lanche','Jantar','Outra','Nenhuma']),
  written('nutri-week-worked','O que funcionou bem na sua alimentação nesta semana?'),
  written('nutri-week-change','Que dificuldade ou ajuste você gostaria de discutir na próxima consulta?')
];
export const NUTRI_QUESTIONNAIRE_TEMPLATES = [
  {id:'primeira-consulta', title:'Primeira consulta nutricional', intervalDays:0, questions:[
    written('nutri-intake-goal','O que você gostaria de alcançar com o acompanhamento?',true),
    written('nutri-intake-day','Como são os horários de trabalho, estudo, sono e refeições em um dia típico?',true),
    written('nutri-intake-food','Quais alimentos e pratos você gosta de comer? Há algum que prefere evitar?'),
    written('nutri-intake-allergy','Tem alguma alergia, intolerância ou outra restrição alimentar que deseja informar?'),
    written('nutri-intake-care','Há condições de saúde, medicamentos ou suplementos que gostaria de informar à nutricionista?'),
    written('nutri-intake-prep','Quem compra e prepara a comida? O que vale considerar sobre tempo, orçamento ou acesso aos alimentos?'),
    written('nutri-intake-prior','O que já tentou mudar na alimentação? O que ajudou e o que dificultou?'),
    written('nutri-intake-first','Qual mudança seria viável começar nesta semana?')
  ]},
  {id:'recordatorio', title:'Recordatório alimentar de 24 horas', intervalDays:0, questions:[
    written('nutri-recall-first','Ao acordar ontem, qual foi a primeira coisa que comeu ou bebeu? Informe horário e quantidade aproximada.',true),
    written('nutri-recall-rest','O que mais comeu ou bebeu até ir dormir? Inclua horários, porções e formas de preparo.',true),
    written('nutri-recall-extras','Entraram lanches, molhos, bebidas ou pequenas porções entre as refeições?'),
    choice('nutri-recall-usual','Esse dia se pareceu com sua rotina habitual?',['Sim','Em parte','Não']),
    written('nutri-recall-context','Onde e com quem fez as refeições? Houve algo diferente nesse dia?')
  ]},
  {id:'semanal', title:'Check-in semanal de alimentação', intervalDays:7, questions:week},
  {id:'percepcoes', title:'Fome, saciedade e contexto das refeições', intervalDays:7, questions:[
    written('nutri-signals-hunger','Como você percebe que está com fome antes das refeições?',true),
    written('nutri-signals-full','O que costuma indicar que já comeu o suficiente para se sentir confortável?'),
    choice('nutri-signals-time','Em que momento do dia é mais difícil perceber esses sinais?',['Manhã','Tarde','Noite','Varia bastante','Não percebi dificuldade']),
    written('nutri-signals-context','Como a pressa, as telas ou o ambiente influenciaram suas refeições nesta semana?'),
    written('nutri-signals-talk','Há alguma situação que gostaria de conversar com a nutricionista?')
  ]},
  {id:'preferencias', title:'Preferências e substituições do plano', intervalDays:0, questions:[
    written('nutri-pref-keep','Quais refeições ou preparações você gostaria de manter no plano?',true),
    written('nutri-pref-swap','Qual alimento você gostaria de trocar e por quê?'),
    choice('nutri-pref-barrier','Qual fator mais pesa na escolha de uma substituição?',['Sabor','Preço','Disponibilidade','Tempo de preparo','Restrição alimentar','Outro']),
    written('nutri-pref-site','Em quais refeições você costuma comer fora? Que opções geralmente encontra?'),
    written('nutri-pref-propose','Que substituições fazem sentido para sua rotina e gostaria de avaliar na consulta?')
  ]},
  {id:'treino', title:'Alimentação e rotina de treino', intervalDays:7, questions:[
    written('nutri-train-times','Que atividades você fez nesta semana e em quais horários?',true),
    written('nutri-train-before','O que costuma comer e beber antes de treinar? Quanto tempo antes?'),
    written('nutri-train-after','Como costuma ser sua primeira refeição depois do treino?'),
    scale('nutri-train-energy','De 0 a 10, como esteve sua disposição durante os treinos?'),
    written('nutri-train-comfort','Sentiu algum desconforto durante ou depois da atividade? Em que situação?'),
    written('nutri-train-adjust','O que gostaria de ajustar para conciliar alimentação e treino?')
  ]}
];
