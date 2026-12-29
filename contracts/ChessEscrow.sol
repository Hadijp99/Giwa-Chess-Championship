// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Escrow taruhan catur, KHUSUS GIWA Sepolia (testnet). Belum diaudit.
contract ChessEscrow {
    enum Status { None, Open, Active, Closed }
    struct Game {
        address white;
        address black;
        address token; // address(0) = ETH
        uint256 stake;
        uint64 deadline; // setelah ini, dana bisa dikembalikan
        Status status;
    }

    uint256 public constant TIMEOUT = 24 hours;
    /// Penerima biaya platform 1% dari pot setiap game yang selesai.
    address public constant FEE_RECIPIENT = 0xebaB2e42c038376D88D6cdEf850984D47EC7A15b;
    uint256 public constant FEE_PERCENT = 1;
    address public immutable owner;
    address public referee;
    uint256 public nextId = 1;
    mapping(uint256 => Game) private games;
    mapping(address => bool) public allowedToken;
    mapping(address => uint256) public owed; // ETH yang gagal terkirim
    uint256 private lock = 1;

    event Created(uint256 indexed id, address indexed white, address token, uint256 stake);
    event Joined(uint256 indexed id, address indexed black);
    event Finished(uint256 indexed id, address winner);
    event Refunded(uint256 indexed id);
    event TokenSet(address indexed token, bool allowed);

    modifier onlyOwner() { require(msg.sender == owner, "bukan owner"); _; }
    modifier noReentry() { require(lock == 1, "reentrancy"); lock = 2; _; lock = 1; }

    constructor(address _referee) {
        require(block.chainid == 91342, "hanya GIWA Sepolia");
        require(_referee != address(0), "wasit kosong");
        owner = msg.sender;
        referee = _referee;
    }

    function setReferee(address r) external onlyOwner { require(r != address(0), "wasit kosong"); referee = r; }

    /// Daftarkan atau cabut token ERC-20 testnet.
    function setToken(address token, bool allowed) external onlyOwner {
        require(token.code.length > 0, "bukan kontrak");
        allowedToken[token] = allowed;
        emit TokenSet(token, allowed);
    }

    function getGame(uint256 id) external view returns (Game memory) { return games[id]; }

    function create(address token, uint256 stake) external payable noReentry returns (uint256 id) {
        require(stake > 0, "taruhan nol");
        require(token == address(0) || allowedToken[token], "token belum didaftarkan");
        id = nextId++;
        games[id] = Game(msg.sender, address(0), token, stake, 0, Status.Open);
        _collect(token, stake);
        emit Created(id, msg.sender, token, stake);
    }

    function join(uint256 id) external payable noReentry {
        Game storage g = games[id];
        require(g.status == Status.Open, "room tidak terbuka");
        require(msg.sender != g.white, "tidak bisa lawan diri sendiri");
        g.black = msg.sender;
        g.status = Status.Active;
        g.deadline = uint64(block.timestamp + TIMEOUT);
        _collect(g.token, g.stake);
        emit Joined(id, msg.sender);
    }

    function cancel(uint256 id) external noReentry {
        Game storage g = games[id];
        require(g.status == Status.Open && msg.sender == g.white, "tidak bisa dibatalkan");
        g.status = Status.Closed;
        _pay(g.token, g.white, g.stake);
        emit Refunded(id);
    }

    /// winner = address(0) berarti seri. Siapa pun boleh mengirim, asal tanda tangan wasit sah.
    function finish(uint256 id, address winner, bytes calldata sig) external noReentry {
        Game storage g = games[id];
        require(g.status == Status.Active, "game tidak aktif");
        require(winner == address(0) || winner == g.white || winner == g.black, "pemenang salah");
        bytes32 h = keccak256(abi.encode(block.chainid, address(this), id, winner));
        require(_recover(h, sig) == referee, "tanda tangan salah");
        g.status = Status.Closed;
        uint256 share = (g.stake * FEE_PERCENT) / 100; // biaya dari tiap pemain
        if (winner == address(0)) {
            _pay(g.token, g.white, g.stake - share);
            _pay(g.token, g.black, g.stake - share);
        } else {
            _pay(g.token, winner, (g.stake - share) * 2);
        }
        if (share > 0) _pay(g.token, FEE_RECIPIENT, share * 2);
        emit Finished(id, winner);
    }

    /// Jalan keluar jika server wasit mati.
    function refundExpired(uint256 id) external noReentry {
        Game storage g = games[id];
        require(g.status == Status.Active && block.timestamp > g.deadline, "belum kedaluwarsa");
        g.status = Status.Closed;
        _pay(g.token, g.white, g.stake);
        _pay(g.token, g.black, g.stake);
        emit Refunded(id);
    }

    function withdraw() external noReentry {
        uint256 amount = owed[msg.sender];
        require(amount > 0, "kosong");
        owed[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "gagal kirim");
    }

    function _collect(address token, uint256 amount) private {
        if (token == address(0)) {
            require(msg.value == amount, "jumlah ETH salah");
            return;
        }
        require(msg.value == 0, "jangan kirim ETH");
        uint256 before = _balance(token);
        _call(token, abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, address(this), amount));
        require(_balance(token) - before == amount, "token dengan potongan tidak didukung");
    }

    function _pay(address token, address to, uint256 amount) private {
        if (token == address(0)) {
            (bool ok, ) = to.call{value: amount, gas: 50000}("");
            if (!ok) owed[to] += amount;
        } else {
            _call(token, abi.encodeWithSignature("transfer(address,uint256)", to, amount));
        }
    }

    function _balance(address token) private view returns (uint256) {
        (bool ok, bytes memory d) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", address(this)));
        require(ok && d.length >= 32, "balanceOf gagal");
        return abi.decode(d, (uint256));
    }

    function _call(address token, bytes memory data) private {
        (bool ok, bytes memory d) = token.call(data);
        require(ok && (d.length == 0 || abi.decode(d, (bool))), "transfer token gagal");
    }

    function _recover(bytes32 h, bytes calldata sig) private pure returns (address) {
        require(sig.length == 65, "panjang tanda tangan salah");
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h));
        return ecrecover(digest, uint8(sig[64]), bytes32(sig[0:32]), bytes32(sig[32:64]));
    }
}
