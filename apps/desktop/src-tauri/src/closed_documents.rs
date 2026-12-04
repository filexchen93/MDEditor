use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
};

// Keep the same number of entries as the UI's closed-file history.
const CLOSED_LIMIT: usize = 20;

#[derive(Default)]
pub(crate) struct ClosedDocumentHistory(VecDeque<PathBuf>);

impl ClosedDocumentHistory {
    pub(crate) fn remember(&mut self, path: PathBuf) {
        self.forget(&path);
        self.0.push_front(path);
        self.0.truncate(CLOSED_LIMIT);
    }

    pub(crate) fn contains(&self, path: &Path) -> bool {
        self.0.iter().any(|entry| entry == path)
    }

    pub(crate) fn forget(&mut self, path: &Path) {
        self.0.retain(|entry| entry != path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reopens_a_closed_path_independently_of_the_recent_list() {
        let recent: Vec<_> = (1..=10).map(|i| PathBuf::from(format!("{i}.md"))).collect();
        let first = PathBuf::from("中文🙂.md");
        assert!(!recent.contains(&first));
        let mut history = ClosedDocumentHistory::default();
        assert!(!history.contains(&first));
        history.remember(first.clone());
        assert!(history.contains(&first));
        assert!(!history.contains(Path::new("another.md")));
        history.forget(&first);
        assert!(!history.contains(&first));
        assert_eq!(recent.len(), 10);
    }

    #[test]
    fn repeated_closure_refreshes_a_path_without_consuming_an_extra_slot() {
        let mut history = ClosedDocumentHistory::default();
        for i in 0..CLOSED_LIMIT {
            history.remember(PathBuf::from(format!("{i}.md")));
        }
        history.remember(PathBuf::from("0.md"));
        assert!(history.contains(Path::new("1.md")));
        history.remember(PathBuf::from("new.md"));
        assert!(history.contains(Path::new("0.md")));
        assert!(!history.contains(Path::new("1.md")));
        assert_eq!(history.0.len(), CLOSED_LIMIT);
        assert!(!ClosedDocumentHistory::default().contains(Path::new("0.md")));
    }
}
