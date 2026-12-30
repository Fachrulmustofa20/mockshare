export interface FolderTreeNode<T> {
  name: string;
  fullPath: string;
  items: T[];
  children: FolderTreeNode<T>[];
  totalCount: number;
}

export function normalizeFolderPath(raw: string): string {
  return raw
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .join('/');
}

export function buildFolderTree<T>(
  items: T[],
  explicitFolders: string[],
  getFolder: (item: T) => string,
  includeEmptyFolders: boolean
): { rootFolders: FolderTreeNode<T>[]; rootItems: T[] } {
  const nodeMap = new Map<string, FolderTreeNode<T>>();
  const rootFolders: FolderTreeNode<T>[] = [];
  const rootItems: T[] = [];

  const ensureNode = (rawPath: string): FolderTreeNode<T> | null => {
    const clean = normalizeFolderPath(rawPath);
    if (!clean) return null;
    const segments = clean.split('/');
    let currentPath = '';
    let parentNode: FolderTreeNode<T> | null = null;

    for (const segment of segments) {
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      let node = nodeMap.get(currentPath);
      if (!node) {
        node = {
          name: segment,
          fullPath: currentPath,
          items: [],
          children: [],
          totalCount: 0,
        };
        nodeMap.set(currentPath, node);
        if (parentNode) {
          parentNode.children.push(node);
        } else {
          rootFolders.push(node);
        }
      }
      parentNode = node;
    }

    return parentNode;
  };

  if (includeEmptyFolders) {
    for (const folderPath of explicitFolders) {
      ensureNode(folderPath);
    }
  }

  for (const item of items) {
    const node = ensureNode(getFolder(item));
    if (!node) {
      rootItems.push(item);
    } else {
      node.items.push(item);
    }
  }

  const sortAndCount = (node: FolderTreeNode<T>): number => {
    node.children.sort((a, b) => a.name.localeCompare(b.name));
    let total = node.items.length;
    for (const child of node.children) {
      total += sortAndCount(child);
    }
    node.totalCount = total;
    return total;
  };

  rootFolders.sort((a, b) => a.name.localeCompare(b.name));
  for (const root of rootFolders) {
    sortAndCount(root);
  }

  return { rootFolders, rootItems };
}
