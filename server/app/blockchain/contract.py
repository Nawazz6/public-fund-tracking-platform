import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import Any

from web3 import Web3
from web3.contract import Contract

from app.core.config import Settings, get_settings

DEFAULT_ABI_PATH = Path(__file__).resolve().parent / "abi" / "PublicFundTracker.json"
ON_CHAIN_AMOUNT_SCALE = 100  # Store currency amounts in exact 2-decimal minor units on-chain


def decimal_to_on_chain_units(amount: Decimal) -> int:
    """Convert a 2-decimal currency amount to positive uint256 minor units (cents/paise)."""
    quantized = amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    units = int((quantized * ON_CHAIN_AMOUNT_SCALE).to_integral_value(rounding=ROUND_HALF_UP))
    if units <= 0:
        raise ValueError("On-chain amount must be greater than zero.")
    return units


def normalize_tx_hash(value: bytes | str) -> str:
    """Return a canonical lowercase `0x`-prefixed transaction hash string."""
    if isinstance(value, (bytes, bytearray)):
        hex_str = value.hex()
    else:
        hex_str = str(value).strip()
    if hex_str.startswith(("0x", "0X")):
        hex_str = hex_str[2:]
    return f"0x{hex_str.lower()}"


def keccak256_text(text: str) -> bytes:
    """Compute a 32-byte keccak256 digest matching Solidity's `keccak256(bytes(text))`."""
    return bytes(Web3.keccak(text=text))


def load_contract_manifest(abi_path: Path | None = None) -> dict[str, Any]:
    """Load the exported PublicFundTracker ABI + deployment manifest JSON."""
    path = abi_path or DEFAULT_ABI_PATH
    if not path.exists():
        raise FileNotFoundError(
            f"Contract ABI manifest not found at {path}. "
            "Run `npm --prefix contracts run deploy:local` first."
        )
    with path.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict) or "abi" not in data:
        raise ValueError(f"Invalid contract manifest at {path}: missing 'abi' field.")
    return data


class BlockchainContractClient:
    """Thin Web3.py wrapper for the deployed `PublicFundTracker` contract."""

    def __init__(
        self,
        *,
        app_settings: Settings | None = None,
        web3_instance: Web3 | None = None,
        abi_path: Path | None = None,
    ) -> None:
        self._settings = app_settings or get_settings()
        manifest = load_contract_manifest(abi_path)
        self.abi: list[dict[str, Any]] = manifest["abi"]
        raw_address = self._settings.CONTRACT_ADDRESS or str(manifest.get("address", ""))
        self.contract_address: str = Web3.to_checksum_address(raw_address)
        self.chain_id: int = self._settings.BLOCKCHAIN_CHAIN_ID
        self.w3: Web3 = web3_instance or Web3(
            Web3.HTTPProvider(
                self._settings.BLOCKCHAIN_RPC_URL,
                request_kwargs={"timeout": 10},
            )
        )
        self.contract: Contract = self.w3.eth.contract(
            address=self.contract_address,
            abi=self.abi,
        )

    def is_connected(self) -> bool:
        """Return True if the configured Ethereum JSON-RPC endpoint is reachable."""
        try:
            return bool(self.w3.is_connected())
        except Exception:
            return False
