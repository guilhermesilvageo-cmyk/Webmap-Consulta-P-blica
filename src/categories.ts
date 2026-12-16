export const categories = [
  {id:"abastecimento", label:"Abastecimento humano", color:"#1976d2", detail:"Água para consumo humano"},
  {id:"preservacao",label:"Preservação da vida aquática",color:"#168b72",detail:"Conservação de ambientes e comunidades aquáticas"},
  {id:"recreacao-primaria",label:"Recreação de contato primário",color:"#0284c7",detail:"Banho, natação e mergulho"},
  {id:"recreacao-secundaria",label:"Recreação de contato secundário",color:"#7952b3",detail:"Atividades de lazer com contato eventual"},
  {id:"irrigacao",label:"Irrigação",color:"#4e8c23",detail:"Hortaliças, culturas, jardins e parques"},
  {id:"aquicultura",label:"Aquicultura",color:"#087f8c",detail:"Criação de organismos aquáticos"},
  {id:"pesca",label:"Pesca",color:"#945e31",detail:"Atividade pesqueira"},
  {id:"pesca-amadora",label:"Pesca recreativa",color:"#db7829",detail:"Pesca amadora ou esportiva"},
  {id:"dessedentacao",label:"Dessedentação animal",color:"#b45309",detail:"Água para os animais"},
  {id:"navegacao",label:"Navegação",color:"#4055af",detail:"Deslocamento por corpos d’água"},
  {id:"paisagem",label:"Harmonia paisagística",color:"#c44d75",detail:"Qualidade visual e paisagística"},
] as const;
export const categoryInfo = (id:string) => categories.find(c=>c.id===id);
