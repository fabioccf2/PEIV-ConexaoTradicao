/**
 * Configuração da aplicação web/PWA — Conexão & Tradição
 *
 * firebaseConfig: dados do app Web registrado no projeto Firebase
 * (Console do Firebase → Configurações do projeto → Seus apps → Web).
 * Estes valores são públicos por natureza: quem protege os dados são as
 * regras de segurança do Firestore e a verificação do token na API.
 *
 * API_BASE_URL: endereço da API REST publicada na Vercel (pasta /api deste repositório).
 */

export const firebaseConfig = {
  apiKey: "AIzaSyDSnJi8ObuRpm0ub0YhFA4gYtunzOBtGuw",
  authDomain: "conexao-e-tradicao.firebaseapp.com",
  projectId: "conexao-e-tradicao",
  storageBucket: "conexao-e-tradicao.firebasestorage.app",
  messagingSenderId: "455608861255",
  appId: "1:455608861255:web:38e2cd823a2dae080e6762"
};

// API REST publicada na Vercel (projeto peiv-conexao-tradicao, Root Directory = api).
export const API_BASE_URL = "https://peiv-conexao-tradicao.vercel.app";
