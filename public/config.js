export const CHAIN = {
  id: 91342,
  hex: '0x164ce',
  name: 'GIWA Sepolia',
  rpc: 'https://sepolia-rpc.giwa.io',
  explorer: 'https://sepolia-explorer.giwa.io',
};

// Daftarkan token ERC-20 testnet di sini SETELAH memanggil setToken(alamat, true) di kontrak.
export const TOKENS = [
  { symbol: 'ETH', address: '0x0000000000000000000000000000000000000000', decimals: 18 },
  // { symbol: 'TKN', address: '0x...', decimals: 18 },
];

export const ABI = [
  'function create(address token,uint256 stake) payable returns (uint256)',
  'function join(uint256 id) payable',
  'function cancel(uint256 id)',
  'function finish(uint256 id,address winner,bytes sig)',
  'function refundExpired(uint256 id)',
  'function withdraw()',
  'function getGame(uint256 id) view returns (tuple(address white,address black,address token,uint256 stake,uint64 deadline,uint8 status))',
  'event Created(uint256 indexed id,address indexed white,address token,uint256 stake)',
];
