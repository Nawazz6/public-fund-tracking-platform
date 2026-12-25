import { Contract, type ContractRunner } from 'ethers';
import manifest from './PublicFundTracker.json';

export const CONTRACT_ADDRESS: string =
  import.meta.env.VITE_CONTRACT_ADDRESS || manifest.address;

export const CONTRACT_ABI = manifest.abi;

export function getPublicFundTrackerContract(runner: ContractRunner): Contract {
  return new Contract(CONTRACT_ADDRESS, CONTRACT_ABI, runner);
}
